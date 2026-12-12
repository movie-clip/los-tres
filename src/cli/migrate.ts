import { getDb } from '../db/client';
import { runMigrations } from '../db/migrate';
import { sealFeedAddress } from '../server/auth/feed-address';
import { runCli } from './shared';

// Applies pending migrations. Run as `npm run db:migrate` or the `migrate`
// image verb; the `server` verb runs it on every start. It says how many feed
// addresses it sealed (US-10.3), and never which.
void runCli('migrate', async () => {
  if (process.argv.length > 2) {
    console.error('usage: migrate');
    return 2;
  }
  const { sealedFeedAddresses } = await runMigrations(getDb(), { sealFeedAddress });
  if (sealedFeedAddresses > 0) console.log(`migrate: sealed ${sealedFeedAddresses} feed addresses`);
  console.log('migrate: up to date');
  return 0;
});
