import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { BlockList, isIPv4 } from 'node:net';

const reserved = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8],
  ['169.254.0.0',16], ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24],
  ['192.88.99.0',24], ['192.168.0.0',16], ['198.18.0.0',15], ['198.51.100.0',24],
  ['203.0.113.0',24], ['224.0.0.0',3],
]) reserved.addSubnet(network, bits);

export const sha = data => createHash('sha256').update(data).digest('hex');
export function tree(files) {
  return sha(files.sort().map(file => file + ':' + sha(readFileSync(file))).join('\n'));
}
const paths = dir => readdirSync(dir, { withFileTypes: true })
  .filter(file => file.isFile()).map(file => dir + '/' + file.name);
const schema = () => tree(paths('apps/api/migrations').filter(f => f.endsWith('.sql')));
const operations = () => tree(['docker-compose.yml', ...paths('deploy')]);

export function manifest(input) {
  const { REVISION, API_IMAGE, WEB_IMAGE, MYSQL_IMAGE, RESTIC_IMAGE } = input;
  const registry = API_IMAGE?.split('/')[0];
  const pinned = (image, name) => image?.startsWith(name + '@sha256:') &&
    /^[a-f0-9]{64}$/.test(image.slice(name.length + 8));
  if (!/^[0-9a-f]{40}$/.test(REVISION) ||
      !/^\d{12}\.dkr\.ecr\.ap-south-1\.amazonaws\.com$/.test(registry) ||
      !pinned(API_IMAGE, registry + '/dezzlr-api') || !pinned(WEB_IMAGE, registry + '/dezzlr-web') ||
      !pinned(MYSQL_IMAGE, 'mysql') || !pinned(RESTIC_IMAGE, 'restic/restic'))
    throw Error('Expected a commit and four immutable image digests');
  return Object.entries({ REVISION, API_IMAGE, WEB_IMAGE, MYSQL_IMAGE, RESTIC_IMAGE,
    SCHEMA_SHA: schema(), OPS_SHA: operations() }).map(([key, value]) => key + '=' + value + '\n').join('');
}

export function validate(text, expected) {
  const release = Object.fromEntries(text.trimEnd().split('\n').map(line => line.split('=')));
  if (sha(text) !== expected || manifest(release) !== text) throw Error('Release mismatch');
  return release;
}

export function compatible(previous, next) {
  if (previous.SCHEMA_SHA !== next.SCHEMA_SHA || previous.MYSQL_IMAGE !== next.MYSQL_IMAGE)
    throw Error('Database change requires a separate migration rehearsal');
}

export function environment(services, stage, release) {
  if (!['staging','production'].includes(stage)) throw Error('Invalid target');
  const { api, web, mysql } = services;
  const env = api.environment;
  const staging = stage === 'staging';
  const prefix = staging ? 'staging-' : '';
  const domains = [staging ? 'staging.dezzlr.com' : 'dezzlr.com',
    ...['merchant','admin','api'].map(s => prefix + s + '.dezzlr.com')];
  const passwords = [mysql.environment.MYSQL_ROOT_PASSWORD, mysql.environment.MYSQL_PASSWORD, env.DB_PASSWORD];
  const sms = [env.SMS_AUTH_KEY, env.SMS_TEMPLATE_ID, env.SMS_SENDER_ID];
  const tester = web.environment.STAGING_TESTER_IP;
  if (staging) {
    if (!isIPv4(tester) || reserved.check(tester) ||
        env.SMS_PROVIDER !== 'disabled' || sms.some(Boolean) || env.SMS_ALERT_WEBHOOK_URL ||
        env.PUSH_DELIVERY_ENABLED !== 'false' || !/^rzp_test_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID))
      throw Error('Invalid staging access or delivery configuration');
  } else if (env.SMS_PROVIDER !== 'msg91' || !sms.every(s => s?.trim()) ||
             !/^rzp_live_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID)) {
    throw Error('Invalid production provider configuration');
  }
  if (Object.keys(services).length !== 3 || Object.values(services).some(s => s.build) ||
      api.image !== release.API_IMAGE || web.image !== release.WEB_IMAGE || mysql.image !== release.MYSQL_IMAGE ||
      env.DB_HOST !== 'mysql' || env.DB_NAME !== 'dezzlr_' + stage || env.DB_PORT !== '3306' ||
      env.RUN_MIGRATIONS_ON_START !== 'false' || env.DB_POOL_SIZE !== '12' ||
      new Set(passwords).size !== 3 || passwords.some(p => !/^[a-f0-9]{64}$/.test(p)) ||
      !env.METRICS_TOKEN || !env.OTP_HMAC_SECRET ||
      env.NODE_ENV !== 'production' || env.PAYMENT_PROVIDER !== 'razorpay' ||
      env.EMAIL_PROVIDER !== 'disabled' || mysql.environment.MYSQL_DATABASE !== env.DB_NAME ||
      ['CUSTOMER','MERCHANT','ADMIN','API'].some((k,i) => web.environment[k+'_DOMAIN'] !== domains[i]) ||
      env.CORS_ORIGINS !== domains.slice(0,3).map(h => 'https://' + h).join(','))
    throw Error('Unsafe target or configuration');
}

function main() {
  if (process.argv[2] === 'create') return process.stdout.write(manifest(process.env));
  const env = process.env;
  const release = validate(readFileSync('release.env', 'utf8'), env.APPROVED_RELEASE_SHA);
  if (env.COMPOSE_PROJECT_NAME !== 'dezzlr-' + env.PILOT_STAGE ||
      env.COMPOSE_ENV_FILES !== '/etc/dezzlr/runtime.env,' + process.cwd() + '/release.env' ||
      env.COMPOSE_FILE !== process.cwd() + '/docker-compose.yml' ||
      env.RESTIC_IMAGE !== release.RESTIC_IMAGE) throw Error('Invalid project');
  const result = spawnSync('docker', ['compose','config','--format','json'], { encoding: 'utf8' });
  if (result.status !== 0) throw Error('Compose configuration error');
  environment(JSON.parse(result.stdout).services, env.PILOT_STAGE, release);
  if (process.argv[2] === 'change') {
    const previous = readFileSync('/opt/dezzlr/current/release.env','utf8');
    const values = Object.fromEntries(previous.trimEnd().split('\n').map(line => line.split('=')));
    compatible(values, release);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch { console.error('Release, database or environment verification failed'); process.exitCode = 1; }
}
