import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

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
  if (Object.keys(services).length !== 3 || Object.values(services).some(s => s.build) ||
      api.image !== release.API_IMAGE || web.image !== release.WEB_IMAGE || mysql.image !== release.MYSQL_IMAGE ||
      env.DB_HOST !== 'mysql' || env.DB_NAME !== 'dezzlr_' + stage || env.DB_PORT !== '3306' ||
      env.RUN_MIGRATIONS_ON_START !== 'false' || env.DB_POOL_SIZE !== '12' ||
      new Set(passwords).size !== 3 || passwords.some(p => !/^[a-f0-9]{64}$/.test(p)) ||
      !env.METRICS_TOKEN || !env.OTP_HMAC_SECRET ||
      !env.RAZORPAY_KEY_ID?.startsWith(staging ? 'rzp_test_' : 'rzp_live_') ||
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
