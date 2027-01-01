import { query as watchQuery, summarize } from '../deploy/watch.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { validateEnvObject } from '../apps/api/dist/config/env.js';

const project = 'dezzlr-test-' + randomBytes(8).toString('hex');
const prebuilt = process.argv.includes('--prebuilt');
const env = {
  API_IMAGE: prebuilt ? process.env.API_IMAGE : project + '-api',
  WEB_IMAGE: prebuilt ? process.env.WEB_IMAGE : project + '-web',
  MYSQL_IMAGE: prebuilt ? process.env.MYSQL_IMAGE : 'mysql:8.4@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea',
  RESTIC_IMAGE: prebuilt ? process.env.RESTIC_IMAGE : 'restic/restic:0.18.0@sha256:4cf4a61ef9786f4de53e9de8c8f5c040f33830eb0a10bf3d614410ee2fcb6120',
  MIGRATION_PASSWORD: randomBytes(32).toString('hex'),
  PATH: process.env.PATH, HOME: process.env.HOME,
  SMS_ALERT_WEBHOOK_URL: 'https://alerts.example.invalid/sms',
  CUSTOMER_DOMAIN: 'shop.localhost', MERCHANT_DOMAIN: 'merchant.localhost',
  ADMIN_DOMAIN: 'admin.localhost', API_DOMAIN: 'api.localhost',
  CORS_ORIGINS: 'https://shop.localhost,https://merchant.localhost,https://admin.localhost',
  PAYOUT_DATA_KEY: randomBytes(32).toString('base64'),
};
for (const key of [
  'MYSQL_ROOT_PASSWORD', 'DB_PASSWORD', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET',
  'QR_SIGNING_SECRET', 'DOCUMENT_SIGNING_SECRET', 'CHECKOUT_TOKEN_SECRET',
  'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET',
  'SMS_AUTH_KEY', 'SMS_TEMPLATE_ID', 'SMS_SENDER_ID', 'OTP_HMAC_SECRET', 'METRICS_TOKEN',
]) env[key] = randomBytes(32).toString('hex');

function compose(...args) {
  const result = spawnSync('docker', ['compose', '--env-file', '/dev/null',
    '-p', project, '-f', 'docker-compose.yml',
    ...(args[0] === 'config' ? [] : ['-f', 'deploy/test-compose.yml']),
    ...(!prebuilt && args[0] === 'build' ? ['-f', 'deploy/test-build.yml'] : []), ...args], { env, encoding: 'utf8' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.slice(-1500));
  return result.stdout;
}
const { services } = JSON.parse(compose('config', '--format', 'json'));

test('API runner installs only production dependencies', () => {
  const dockerfile = readFileSync('apps/api/Dockerfile', 'utf8');
  const runner = dockerfile.split(' AS runner')[1];
  assert.match(runner, /RUN npm ci --omit=dev --omit=optional/);
  assert.doesNotMatch(runner, /COPY .*--from=builder .*node_modules/);
});

test('Compose passes production validation and forwards optional keys', () => {
  const config = validateEnvObject(services.api.environment);
  assert.equal(config.EMAIL_PROVIDER, "disabled");
  assert.equal(config.SMS_PROVIDER, "msg91");
  for (const key of ['OTP_HMAC_SECRET', 'METRICS_TOKEN', 'SMS_ALERT_WEBHOOK_URL']) assert.equal(config[key], env[key]);
});

test('local defaults and explicit managed connection settings reach the API', () => {
  assert.equal(services.api.environment.DB_HOST, 'mysql');
  const override = { DB_HOST: 'managed.example.invalid', DB_PORT: '3308', DB_SSL_MODE: 'required' };
  Object.assign(env, override);
  try {
    const remote = JSON.parse(compose('config', '--format', 'json')).services.api.environment;
    for (const [key, value] of Object.entries(override)) assert.equal(remote[key], value);
  } finally {
    for (const key of Object.keys(override)) delete env[key];
  }
});

test('missing production credentials prevent startup', () => {
  for (const key of ['CHECKOUT_TOKEN_SECRET', 'PAYOUT_DATA_KEY', 'SMS_AUTH_KEY',
    'SMS_TEMPLATE_ID', 'SMS_SENDER_ID']) {
    const value = env[key];
    env[key] = '';
    if (key.startsWith('SMS_')) {
      const rendered = JSON.parse(compose('config', '--format', 'json'));
      assert.throws(() => validateEnvObject(rendered.services.api.environment), new RegExp(key));
    } else {
      assert.throws(() => compose('config', '--quiet'), new RegExp(key));
    }
    env[key] = value;
  }
});

test('separate named volumes cover both storage paths', () => {
  const mounts = services.api.volumes.filter(v => v.type === 'volume');
  const paths = ['/var/dezzlr/private-uploads', '/var/dezzlr/public-media'];
  assert.equal(services.api.environment.PRIVATE_UPLOAD_DIR, paths[0]);
  assert.deepEqual(paths.map(p => mounts.find(v => v.target === p)?.source),
    ['dezzlr_private_uploads', 'dezzlr_public_media']);
});

test('pilot resource budget and migration boundary', () => {
  assert.ok(services.mysql.command.includes('--max-connections=60'));
  assert.ok(services.mysql.command.includes('--innodb-buffer-pool-size=256M'));
  assert.equal(services.api.environment.DB_POOL_SIZE, '12');
  assert.equal(services.api.environment.RUN_MIGRATIONS_ON_START, 'false');
  assert.ok(services.api.environment.DB_USER !== services.mysql.environment.MYSQL_USER);
  assert.ok(!Object.values(services.api.environment).includes(env.MIGRATION_PASSWORD));
  assert.ok(Object.values(services).every(service => !service.build));
});

test('pilot memory limits leave space for the host and backups', () => {
  for (const [service, mib] of Object.entries({mysql:768,api:352,web:96})) {
    assert.equal(Number(services[service].mem_limit), mib * 1024 * 1024);
    assert.equal(services[service].memswap_limit, services[service].mem_limit);
  }
});

test('HTTPS gateway is the only published service', () => {
  assert.deepEqual(Object.keys(services).filter(k => services[k].ports), ['web']);
  for (const key of ['CUSTOMER_DOMAIN', 'MERCHANT_DOMAIN', 'ADMIN_DOMAIN', 'API_DOMAIN'])
    assert.equal(services.web.environment[key], env[key]);
});

if (process.argv.includes('--boot')) {
  test('clean boot, storage persistence and HTTPS routes after API replacement', () => {
    const exec = (...args) => compose('exec', '-T', 'api', ...args);
    assert.ok(Object.values(services).every(s => !s.container_name));
    try {
      const schema = (mode, fails = false) => {
        const result = spawnSync(process.execPath, ['deploy/schema.mjs', mode], {
          env: { ...env, COMPOSE_PROJECT_NAME: project, COMPOSE_ENV_FILES: '/dev/null',
            COMPOSE_FILE: 'docker-compose.yml:deploy/test-compose.yml' }, encoding: 'utf8',
        });
        assert.equal(result.status, fails ? 1 : 0, result.stderr);
      };
      if (!prebuilt) compose('build', 'api', 'web');
      compose('up', '--no-build', '--wait', '--wait-timeout', '120', 'mysql');
      schema('bootstrap');
      const limits = compose('exec','-T','mysql','sh','-ec',
        'MYSQL_PWD="$MYSQL_PASSWORD" mysql -NBu "$MYSQL_USER" "$MYSQL_DATABASE" -e "SELECT @@max_connections,@@innodb_buffer_pool_size,max_daily_orders,invite_only,reservations_paused,max_active_shops FROM platform_settings"');
      assert.equal(limits.trim(), '60\t268435456\t15\t1\t1\t3');
      schema('bootstrap', true);
      schema('gate');
      compose('up', '--no-build', '--wait', '--wait-timeout', '120');
      schema('check');
      schema('gate', true);
      exec('node', '-e', `
        const { DatabaseService } = require('./apps/api/dist/database/database.service.js');
        const db = new DatabaseService();
        db.query('CREATE TABLE denied_runtime_ddl (id INT)').then(() => process.exit(1),
          e => process.exit(e.code === 'ER_TABLEACCESS_DENIED_ERROR' ? 0 : 1));
      `);
      assert.equal(exec('id', '-un').trim(), 'node');
      exec('node', '-e', `
        const assert = require('node:assert/strict');
        const fromApi = require('node:module').createRequire('/app/apps/api/package.json');
        for (const name of ['jest', 'typescript', '@nestjs/cli', 'tsx']) {
          assert.throws(() => fromApi.resolve(name), { code: 'MODULE_NOT_FOUND' }, name + ' leaked into the runner');
        }
        fetch('http://localhost:3001/health').then(async response => {
          assert.equal(response.status, 200);
          assert.equal((await response.json()).status, 'ok');
        });
      `);
      exec('sh', '-ec', 'umask 077; echo private > "$PRIVATE_UPLOAD_DIR/probe"; echo public > "$PRIVATE_UPLOAD_DIR/../public-media/probe"');
      const checkUploads = () => exec('sh', '-ec', `
        cd /var/dezzlr
        for dir in private-uploads public-media; do
          test -w "$dir" && test -r "$dir/probe" && test -w "$dir/probe" || exit 1
          test "$(stat -c %a "$dir/probe")" = 600
          sha256sum "$dir/probe"
        done
      `);
      const uploadHashes = checkUploads();
      compose('up', '--wait', '--wait-timeout', '90', '--force-recreate', '--no-deps', 'api');
      assert.equal(exec('sh', '-ec', 'cat "$PRIVATE_UPLOAD_DIR/probe" "$PRIVATE_UPLOAD_DIR/../public-media/probe"'), 'private\npublic\n');
      exec('node', '-e', `fetch("http://localhost:3001/ready", {
        headers: {"X-Metrics-Token": process.env.METRICS_TOKEN}
      }).then(async r => {if ((await r.json()).database !== 'connected') process.exit(1)})`);
      exec('sh', '-ec', `ADMIN_EMAIL=bootstrap@example.invalid ADMIN_FULL_NAME=Test ADMIN_PASSWORD=$(node -p "require('crypto').randomBytes(32).toString('hex')") node apps/api/dist/database/cli-create-admin.js`);
      const ca = compose('exec', '-T', 'web', 'cat', '/data/caddy/pki/authorities/local/root.crt');
      exec('node', '-e', readFileSync('deploy/check-https.cjs', 'utf8'), '--', ca);

      if (process.argv.includes('--previous')) {
        assert.ok(prebuilt);
        const current = { API_IMAGE: env.API_IMAGE, WEB_IMAGE: env.WEB_IMAGE };
        const previous = { API_IMAGE: process.env.PREVIOUS_API, WEB_IMAGE: process.env.PREVIOUS_WEB };
        const imageId = name => {
          const result = spawnSync('docker', ['image', 'inspect', '--format', '{{.Id}}', name], { env, encoding: 'utf8' });
          assert.equal(result.status, 0);
          return result.stdout.trim();
        };
        assert.notEqual(imageId(current.API_IMAGE), imageId(previous.API_IMAGE));
        for (const target of [previous, current]) {
          compose('stop', 'api');
          Object.assign(env, target);
          schema('gate');
          compose('up', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '120');
          for (const service of ['api', 'web']) {
            const id = compose('ps', '-q', service).trim();
            const actual = spawnSync('docker', ['inspect','--format','{{.Image}}',id], { env, encoding: 'utf8' });
            assert.equal(actual.stdout.trim(), imageId(target[service.toUpperCase()+'_IMAGE']));
          }
          assert.equal(exec('cat', '/var/dezzlr/private-uploads/probe'), 'private\n');
          exec('node', '-e', `
            const https = require('node:https');
            https.get({hostname:'web',servername:'api.localhost',headers:{Host:'api.localhost'},
              ca:process.argv[1],path:'/api/v1/config/public'}, r => process.exit(r.statusCode===200 ? 0 : 1))
              .on('error', () => process.exit(1));
          `, '--', ca);
        }
        console.log('Verified previous and current image IDs, local HTTPS and persistent upload');
      }
      const recovery = (...args) => {
        const result = spawnSync('bash', ['deploy/recovery.sh', ...args], {
          env: { ...env, COMPOSE_PROJECT_NAME: project, COMPOSE_ENV_FILES: '/dev/null',
            COMPOSE_FILE: 'docker-compose.yml:deploy/test-compose.yml',
            RESTIC_PASSWORD: env.METRICS_TOKEN, RESTIC_REPOSITORY: '/repo' },
          timeout: 120000, maxBuffer: 16 * 1024 * 1024,
        });
        assert.equal(result.status, 0, result.stderr.toString().slice(-1000));
        return result.stdout;
      };
      const probe = spawnSync(process.execPath, ['deploy/watch.mjs', 'check'], {
        env: { ...env, COMPOSE_PROJECT_NAME: project, COMPOSE_ENV_FILES: '/dev/null',
          COMPOSE_FILE: 'docker-compose.yml:deploy/test-compose.yml' }, encoding: 'utf8',
      });
      assert.equal(probe.status, 0, probe.stdout + probe.stderr);
      const sql = command => compose('exec', '-T', 'mysql', 'sh', '-ec',
        'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u "$MYSQL_USER" "$MYSQL_DATABASE" -Nse "$1"', 'sh', command);
      // Only the fixture's ciphertext enters the backup. Exercise the API's
      // payout codec against the restored row with the independently supplied key.
      sql('CREATE TABLE payout_probe (id INT PRIMARY KEY, payload VARBINARY(512) NOT NULL)');
      const payoutProbe = mode => exec('node', '-e', `
        const { DatabaseService } = require('./apps/api/dist/database/database.service.js');
        const { encryptField, decryptField } = require('./apps/api/dist/common/crypto.js');
        const db = new DatabaseService();
        const sample = 'synthetic-payout-test';
        const key = process.env.PAYOUT_DATA_KEY;
        (async () => {
          if (process.argv[1] === 'seed') {
            await db.execute('INSERT INTO payout_probe VALUES (1, ?)', [encryptField(sample, key)]);
          }
          const [row] = await db.query('SELECT payload FROM payout_probe WHERE id = 1');
          if (decryptField(row.payload, key) !== sample) process.exitCode = 1;
        })().catch(() => { process.exitCode = 1; }).finally(() => db.onModuleDestroy());
      `, mode);
      payoutProbe('seed');
      recovery('init');
      recovery('maintenance');
      assert.equal(compose('ps', '--status', 'running', '-q', 'api').trim(), '');
      schema('gate');
      compose('up', '--no-build', '--wait', 'api');
      recovery('backup');
      const started = exec('cat', '/proc/1/stat').split(' ')[21];
      const apiId = compose('ps', '-q', 'api');
      recovery('hourly');
      assert.equal(compose('ps', '-q', 'api'), apiId);
      assert.equal(exec('cat', '/proc/1/stat').split(' ')[21], started);
      // Run the actual monitor query on MySQL, including a retryable signed
      // decline, a failed signature and a replay. Only one should count.
      sql(`INSERT INTO payment_webhook_events
          (id,provider,provider_event_id,event_type,signature_valid,processing_status,payload_json)
        VALUES (UUID(),'RAZORPAY','decline','payment.failed',1,'PROCESSED',JSON_OBJECT()),
               (UUID(),'RAZORPAY','invalid','payment.failed',0,'FAILED',JSON_OBJECT()),
               (UUID(),'RAZORPAY','duplicate','payment.failed',1,'DUPLICATE_IGNORED',JSON_OBJECT())`);
      assert.equal(summarize(sql('SET @since=UTC_TIMESTAMP()-INTERVAL 10 MINUTE; '+watchQuery).toString(),'').payments,1);
      sql(`INSERT INTO payment_webhook_events
          (id,provider,provider_event_id,event_type,signature_valid,processing_status,payload_json,created_at)
        VALUES (UUID(),'RAZORPAY','stuck','payment.captured',1,'RETRYABLE',JSON_OBJECT(),UTC_TIMESTAMP()-INTERVAL 20 MINUTE)`);
      assert.equal(summarize(sql('SET @since=UTC_TIMESTAMP()-INTERVAL 10 MINUTE; '+watchQuery).toString(),'').webhooks,2);
      sql('CREATE TABLE replay_probe (id INT PRIMARY KEY); INSERT INTO replay_probe VALUES (42)');
      recovery('binlog');
      recovery('verify');
      // A second rotation must update the log pointer and preserve the full.
      recovery('binlog');
      recovery('verify');
      const source = recovery('extract', 'latest', 'source').toString();
      const server = recovery('extract', 'latest', 'server').toString().split('\t')[0];
      assert.match(server, /^[0-9a-f-]{36}$/);
      assert.ok(source.includes(server));
      const [, file, position] = source.match(/SOURCE_LOG_FILE='(binlog\.\d+)', SOURCE_LOG_POS=(\d+)/);
      const bytes = recovery('extract', 'latest', file);
      assert.equal(bytes.subarray(0, 4).toString('hex'), 'fe62696e');
      // A replacement host has no local snapshot pointers or cached index.
      assert.equal(spawnSync('docker', ['volume','rm',project+'-restic-cache'], {env}).status, 0);
      compose('down', '--volumes');
      compose('up', '--wait', 'mysql');
      schema('prepare-restore');
      recovery('restore', 'latest');
      schema('gate');
      assert.equal(sql("SHOW TABLES LIKE 'replay_probe'"), '');
      if (process.argv.includes('--replay')) {
        const decoded = spawnSync('mysqlbinlog', ['--no-defaults', '--start-position=' + position, '-'], { input: bytes });
        assert.equal(decoded.status, 0, decoded.stderr.toString());
        const replay = spawnSync('docker', ['compose', '--env-file', '/dev/null', '-p', project,
          '-f', 'docker-compose.yml', '-f', 'deploy/test-compose.yml', 'exec', '-T', 'mysql',
          'sh', '-ec', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root --binary-mode'], { env, input: decoded.stdout });
        assert.equal(replay.status, 0, replay.stderr.toString());
        assert.equal(sql('SELECT id FROM replay_probe').trim(), '42');
        console.log('Replayed post-dump row 42 from encrypted binary log');
      }
      compose('up', '--wait', 'api');
      payoutProbe('verify');
      assert.equal(checkUploads(), uploadHashes);
      assert.equal(exec('sh', '-ec', 'cat "$PRIVATE_UPLOAD_DIR/probe" "$PRIVATE_UPLOAD_DIR/../public-media/probe"'), 'private\npublic\n');
      assert.equal(compose('exec', '-T', 'mysql', 'sh', '-ec',
        'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u "$MYSQL_USER" "$MYSQL_DATABASE" -Nse "SELECT COUNT(*) FROM users"').trim(), '2');
      console.log('Restored both users and both upload probes into fresh volumes');
    } finally {
      spawnSync('docker', ['volume', 'rm', project + '-repo', project + '-restic-cache'], { env });
      compose('down', '--volumes');
      if (!prebuilt) spawnSync('docker', ['image', 'rm', env.API_IMAGE, env.WEB_IMAGE], { env });
    }
  });
}
