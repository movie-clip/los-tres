import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// `node scripts/run-parallel.mjs <script>...` (#669, 0006 rule 8 amendment 2026-12-12) is what `npm run check` runs
// for lint, typecheck and test. A plain `&` would drop a failure under cmd.exe, so the runner is what makes a red
// step fail the whole. It is run here in a temp folder with its own package.json, as init-env.test.ts does, so no
// real script of the repo runs. No assertion reads a duration (0006 rule 1).

const runner = path.join(process.cwd(), 'scripts', 'run-parallel.mjs');
let tree: string;

/** A fixture script: prints `lines` lines tagged with its name, alternating stdout and stderr, then exits with `code`. */
const SAY = `
const [tag, code = '0', lines = '3'] = process.argv.slice(2);
for (let i = 0; i < Number(lines); i += 1) (i % 2 === 0 ? process.stdout : process.stderr).write(tag + ' line ' + i + '\\n');
process.exitCode = Number(code);
`;

/** A fixture script that proves it ran by writing a file. */
const MARK = `require('node:fs').writeFileSync('ran.txt', 'ran');`;

const SCRIPTS = {
  'ok-a': 'node say.mjs ok-a',
  'ok-b': 'node say.mjs ok-b',
  'ok-c': 'node say.mjs ok-c',
  bad: 'node say.mjs bad 3',
  'bad-two': 'node say.mjs bad-two 2',
  'chatty-a': 'node say.mjs chatty-a 0 400',
  'chatty-b': 'node say.mjs chatty-b 0 400',
  mark: 'node mark.cjs',
};

beforeEach(() => {
  tree = mkdtempSync(path.join(os.tmpdir(), 'run-parallel-'));
  writeFileSync(path.join(tree, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', private: true, scripts: SCRIPTS }));
  writeFileSync(path.join(tree, 'say.mjs'), SAY);
  writeFileSync(path.join(tree, 'mark.cjs'), MARK);
});

afterEach(() => {
  rmSync(tree, { recursive: true, force: true });
});

function run(...names: string[]) {
  // Without the npm_ variables of the run that started Vitest, so the fixture's own package.json is the one npm reads.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_/i.test(key))) as NodeJS.ProcessEnv;
  const result = spawnSync(process.execPath, [runner, ...names], { cwd: tree, encoding: 'utf8', env, timeout: 50_000 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

type Block = { name: string; status: string; lines: string[] };

/** The blocks of an output: a header line `=== <name>: <status>, <n> s ===` and the lines up to the next header or the summary. */
function blocksOf(stdout: string): Block[] {
  const blocks: Block[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const header = /^=== (\S+): (.+), [0-9.]+ s ===$/.exec(line);
    if (header) blocks.push({ name: header[1], status: header[2], lines: [] });
    else if (line.startsWith('run-parallel: starting')) continue;
    else if (line.startsWith('run-parallel:')) break;
    else blocks.at(-1)?.lines.push(line);
  }
  return blocks;
}

const summaryOf = (stdout: string): string => stdout.split(/\r?\n/).filter((line) => line.startsWith('run-parallel:')).at(-1) ?? '';

// Each case starts npm once per script, which takes a second or two on Windows.
describe('scripts/run-parallel.mjs', { timeout: 60_000 }, () => {
  it('runs every named script and exits 0 when all pass, each output whole in its own block', () => {
    const { status, stdout } = run('ok-a', 'ok-b', 'ok-c');
    expect(status).toBe(0);
    const blocks = blocksOf(stdout);
    expect(blocks.map((block) => block.name).sort()).toEqual(['ok-a', 'ok-b', 'ok-c']);
    for (const block of blocks) {
      expect(block.status).toBe('ok');
      // Both streams of the script are in its block.
      for (let i = 0; i < 3; i += 1) expect(block.lines).toContain(`${block.name} line ${i}`);
    }
    expect(summaryOf(stdout)).toBe('run-parallel: all 3 passed');
  });

  it.each([
    ['first', ['bad', 'ok-a', 'ok-b']],
    ['in the middle', ['ok-a', 'bad', 'ok-b']],
    ['last', ['ok-a', 'ok-b', 'bad']],
  ])('exits 1 when the failing script is %s, and the others still run and print', (_where, names) => {
    const { status, stdout } = run(...names);
    expect(status).toBe(1);
    const blocks = blocksOf(stdout);
    expect(blocks.map((block) => block.name).sort()).toEqual(['bad', 'ok-a', 'ok-b']);
    for (const block of blocks) {
      for (let i = 0; i < 3; i += 1) expect(block.lines).toContain(`${block.name} line ${i}`);
      expect(block.status).toBe(block.name === 'bad' ? 'FAILED (exit 3)' : 'ok');
    }
    // The failed name is the last thing printed.
    expect(summaryOf(stdout)).toBe('run-parallel: 1 of 3 failed: bad');
    expect(stdout.trimEnd().split(/\r?\n/).at(-1)).toBe('run-parallel: 1 of 3 failed: bad');
  });

  it('exits 1 and names every failed script, in the order given, when two fail beside one that passes', () => {
    const { status, stdout } = run('bad-two', 'ok-a', 'bad');
    expect(status).toBe(1);
    expect(blocksOf(stdout).find((block) => block.name === 'ok-a')?.status).toBe('ok');
    expect(summaryOf(stdout)).toBe('run-parallel: 2 of 3 failed: bad-two, bad');
  });

  it('exits 1 when the only script fails, and when a named script does not exist', () => {
    expect(run('bad').status).toBe(1);
    const missing = run('ok-a', 'no-such-script');
    expect(missing.status).toBe(1);
    expect(summaryOf(missing.stdout)).toBe('run-parallel: 1 of 2 failed: no-such-script');
  });

  it('keeps the lines of scripts that print a lot at once in separate blocks', () => {
    const { status, stdout } = run('chatty-a', 'chatty-b');
    expect(status).toBe(0);
    const blocks = blocksOf(stdout);
    expect(blocks.map((block) => block.name).sort()).toEqual(['chatty-a', 'chatty-b']);
    for (const block of blocks) {
      // Every tagged line of the block is its own script's, none of the other's, and all 400 are there.
      const tagged = block.lines.filter((line) => /^chatty-[ab] line \d+$/.test(line));
      expect(tagged).toHaveLength(400);
      expect(tagged.every((line) => line.startsWith(`${block.name} `))).toBe(true);
    }
  });

  it.each([
    ['a semicolon', 'ok-a;mark'],
    ['a space', 'ok-a mark'],
    ['a command substitution', '$(mark)'],
    ['an ampersand', 'ok-a&mark'],
    ['a pipe', 'ok-a|mark'],
    ['a leading hyphen', '--help'],
    ['an empty name', ''],
  ])('refuses a name with %s: exit 2, a usage line, and not even a valid name beside it starts', (_what, name) => {
    const { status, stdout, stderr } = run('mark', name);
    expect(status).toBe(2);
    expect(stderr).toContain('usage: node scripts/run-parallel.mjs');
    expect(stdout).toBe('');
    expect(existsSync(path.join(tree, 'ran.txt'))).toBe(false);
  });

  it('refuses a call with no script name', () => {
    const { status, stderr } = run();
    expect(status).toBe(2);
    expect(stderr).toContain('usage: node scripts/run-parallel.mjs');
  });

  it('starts a valid script, which is what the refusals above must not do', () => {
    expect(run('mark').status).toBe(0);
    expect(existsSync(path.join(tree, 'ran.txt'))).toBe(true);
  });
});
