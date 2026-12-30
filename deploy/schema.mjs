// Run on the operator host with Compose pointing at the target project.
// Never forward the rendered environment, SQL text or raw migration errors.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function compose(args, input, extra = {}) {
  const result = spawnSync('docker', ['compose', ...args], {
    encoding: 'utf8', input, env: { ...process.env, ...extra },
  });
  if (result.status !== 0) throw Error('Compose operation failed. Inspect protected diagnostics before retrying.');
  return result.stdout.trim();
}

export function checkHistory(history, expected) {
  if (!expected.length || history !== expected.join('\n')) throw Error('Migration history differs from candidate');
}

export function schema(mode) {
  const { mysql, api } = JSON.parse(compose(['config', '--format', 'json'])).services;
  const db = mysql.environment;
  const app = api.environment;
  if (app.DB_HOST !== 'mysql' || app.DB_NAME !== db.MYSQL_DATABASE ||
      !/^dezzlr(?:_staging|_production)?$/.test(app.DB_NAME) ||
      app.DB_USER !== 'dezzlr_app' || !/^[a-f0-9]{64}$/.test(app.DB_PASSWORD))
    throw Error('Unexpected database target or runtime credential format');
  const sql = query => compose(['exec', '-T', 'mysql', 'sh', '-ec',
    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -NBu root "$MYSQL_DATABASE"'], query);
  const files = readdirSync('apps/api/migrations').filter(f => f.endsWith('.sql')).sort();
  if (mode !== 'check' && compose(['ps', '--status', 'running', '-q', 'api']))
    throw Error('Stop API and worker first');
  if (mode === 'bootstrap' || mode === 'prepare-restore') {
    if (sql('SHOW TABLES') || sql("SELECT 1 FROM mysql.user WHERE user='dezzlr_app'"))
      throw Error('Fresh target required');
    // Never put credentials on argv or replicate the local account into a recovery log.
    sql("SET SESSION sql_log_bin=0; CREATE USER 'dezzlr_app'@'%' IDENTIFIED BY '" + app.DB_PASSWORD +
      "'; GRANT SELECT,INSERT,UPDATE,DELETE ON `" + app.DB_NAME + "`.* TO 'dezzlr_app'@'%';");
    if (mode === 'prepare-restore') return;
    compose(['run', '--rm', '--no-deps', '-T', '-e', 'DB_USER', '-e', 'DB_PASSWORD',
      'api', 'node', 'apps/api/dist/database/cli-migrate.js'], undefined,
    { DB_USER: db.MYSQL_USER, DB_PASSWORD: db.MYSQL_PASSWORD });
    sql("UPDATE platform_settings SET reservations_paused=1, invite_only=1, max_daily_orders=15, max_active_shops=3 WHERE id='default'");
  } else if (!['check', 'gate'].includes(mode)) throw Error('Unknown schema operation');
  if (sql('SELECT COUNT(*) FROM migration_in_progress') !== '0') throw Error('Incomplete migration. Keep writers stopped.');
  checkHistory(sql('SELECT id FROM schema_migrations ORDER BY id'), files);
  if (mode !== 'check' && sql("SELECT 1 FROM platform_settings WHERE id='default' AND reservations_paused=1 AND invite_only=1 AND max_daily_orders=15") !== '1')
    throw Error('Pilot must be paused and invitation-only with 15 daily holds');
  console.log('Schema verified (' + files.length + ' migrations)');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { schema(process.argv[2]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
