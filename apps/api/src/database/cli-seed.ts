import { getAppConfig } from '../config/env';
import { runSeed } from './seed';

async function main() {
  const config = getAppConfig(true);
  if (config.NODE_ENV === 'production') {
    console.error('Refusing to seed demo fixtures when NODE_ENV=production.');
    process.exit(1);
  }
  await runSeed(config);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
