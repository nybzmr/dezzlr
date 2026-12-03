import { getAppConfig } from '../config/env';
import { runSeed } from './seed';

async function main() {
  const config = getAppConfig(true);
  await runSeed(config);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
