// Runs npm scripts side by side and fails if any one of them fails: `node scripts/run-parallel.mjs lint typecheck test`
// is what `npm run check` runs after `db:up` (0006 rule 8, amendment 2026-12-12). A plain `&` does not do it: npm
// runs scripts with cmd.exe on Windows, where `a & b` runs the two in turn and returns b's exit code.
//
// Each name runs as `npm run <name>`, started at once, through a shell. A script's output is kept and printed as
// one block, with its name and seconds, when that script ends, so the lines of two scripts never mix. It waits for
// every script and stops none early: ending a process tree is unreliable on Windows, and one run then shows every
// failure. The failed names come last, and the exit code is 1 when any script failed, was killed or could not start.
// A name is refused (exit 2, nothing started) unless it is letters, digits, `:`, `_` and `-`, and begins with a
// letter or a digit, because it goes to a shell.
import { spawn } from 'node:child_process';

const NAME = /^[A-Za-z0-9][A-Za-z0-9:_-]*$/;
const names = process.argv.slice(2);

if (names.length === 0 || !names.every((name) => NAME.test(name))) {
  console.error('usage: node scripts/run-parallel.mjs <script>...  (each a script name: letters, digits, : _ and -)');
  process.exit(2);
}

// A pipe is not a terminal, so a script would print no colour: pass one on when this run is on a terminal.
const env = process.stdout.isTTY && process.env.NO_COLOR === undefined ? { ...process.env, FORCE_COLOR: '1' } : process.env;

/** Runs `npm run <name>` to its end. `failure` is null for exit 0, else why it counts as failed. */
function run(name) {
  return new Promise((resolve) => {
    const started = Date.now();
    const parts = [];
    let settled = false;
    const finish = (failure) => {
      if (settled) return;
      settled = true;
      resolve({ name, failure, seconds: (Date.now() - started) / 1000, output: parts.join('') });
    };
    const child = spawn(`npm run ${name}`, { shell: true, stdio: ['ignore', 'pipe', 'pipe'], env });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => parts.push(chunk));
    }
    child.on('error', (error) => finish(`could not start: ${error.message}`));
    child.on('close', (code, signal) => {
      if (signal !== null) finish(`killed by ${signal}`);
      else finish(code === 0 ? null : `exit ${code}`);
    });
  });
}

function print({ name, failure, seconds, output }) {
  const status = failure === null ? 'ok' : `FAILED (${failure})`;
  const body = output === '' || output.endsWith('\n') ? output : `${output}\n`;
  process.stdout.write(`\n=== ${name}: ${status}, ${seconds.toFixed(1)} s ===\n${body}`);
}

console.log(`run-parallel: starting ${names.join(', ')}`);
const results = await Promise.all(
  names.map(async (name) => {
    const result = await run(name);
    print(result);
    return result;
  }),
);

const failed = results.filter((result) => result.failure !== null);
if (failed.length === 0) {
  console.log(`\nrun-parallel: all ${results.length} passed`);
} else {
  console.log(`\nrun-parallel: ${failed.length} of ${results.length} failed: ${failed.map((result) => result.name).join(', ')}`);
  process.exitCode = 1;
}
