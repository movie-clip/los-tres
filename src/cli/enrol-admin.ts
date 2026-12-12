import { getDb } from '../db/client';
import { checkAdminEmail } from '../server/auth/accounts';
import { AdminNotFoundError, enrolAdmin } from '../server/auth/second-factor';
import { EMAIL_REFUSALS, runCli } from './shared';
import { readEmail } from './stdin';

const USAGE = 'usage: enrol-admin  (reads the email from stdin)';

// Gives an existing admin a new authenticator key and prints it once (US-2.2). The earlier key, if any,
// stops working and that admin's sessions end. Takes no arguments, as create-admin. The key is printed
// only after `enrolAdmin` committed, so a key on the screen is a key that works. Run as
// `npm run enrol-admin` or the `enrol-admin` image verb.
void runCli('enrol-admin', async () => {
  if (process.argv.length > 2) {
    console.error(USAGE);
    return 2;
  }
  const email = await readEmail();
  const problem = checkAdminEmail(email);
  if (problem) {
    console.error(`enrol-admin: ${EMAIL_REFUSALS[problem]}`);
    console.error(USAGE);
    return 2;
  }
  let enrolled;
  try {
    enrolled = await enrolAdmin(getDb(), email);
  } catch (error) {
    if (!(error instanceof AdminNotFoundError)) throw error;
    console.error('enrol-admin: no admin account has that email');
    return 2;
  }
  const done = enrolled.outcome === 'enrolled' ? 'enrolled' : 'key replaced';
  console.log(`enrol-admin: ${done}, sessions ended${enrolled.lockCleared ? ', lock cleared' : ''}`);
  console.log('enrol-admin: the key below is shown once and cannot be shown again');
  console.log('enrol-admin: enter it in the authenticator app as a time-based key, 6 digits every 30 seconds');
  console.log(enrolled.key);
  return 0;
});
