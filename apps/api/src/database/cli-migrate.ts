import { getAppConfig } from '../config/env';
import { runMigrations } from './migrator';

async function main() {
  const config = getAppConfig(true);
  const applied = await runMigrations(config);
  if (applied.length === 0) {
    console.log('Migrations up to date.');
  } else {
    console.log('Applied migrations:', applied.join(', '));
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
