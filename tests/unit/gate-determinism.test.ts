import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { configDefaults } from 'vitest/config';

import { e2eProject } from '../support/e2e-stack';

// Time in tests (decision 0006; runs 2026-11-23-no-clock-in-gate S-1 and
// 2026-11-23-time-in-tests-rule S-2, 02-design § Rule text and § Enforcement).
// The two cost tests (category-fit-cost, sitemap-performance) assert no wall-clock
// time, only a query-count ceiling. Real timings live in tests/timing/ and run only
// by `npm run test:timing`, a separate Vitest config. This file pins:
// - rule 5: the gate cannot pick the timing tests up, by an include, a script, a
//   hook or the required workflow, and the separate config still sets up the same
//   database as the integration project; the one workflow job that runs them is the
//   `timing` job of gate-repeat.yml, which is manual and report-only (run
//   2026-11-23-gate-repeat-workflow, issue #349, pinned at the end of this file);
// - rule 6: nothing retries a test, in either Vitest config, in Playwright, in a
//   test file, in a script or in any workflow;
// - the escape hatch of the ESLint clock rule (tests/unit/eslint-guardrails.test.ts
//   pins the rule itself): the only directive that may switch it off is the
//   next-line form with a `clock:` reason.

type ProjectConfig = {
  resolve?: { alias?: Record<string, string> };
  test?: {
    name?: string;
    include?: string[];
    maxWorkers?: number;
    fileParallelism?: boolean;
    globalSetup?: string[];
    setupFiles?: string[];
    retry?: unknown;
  };
};
type LoadedConfig = { default: { test: { projects: ProjectConfig[]; retry?: unknown } } };

// The configs sit outside tests/ and TypeScript cannot resolve a `.mts` path
// without allowImportingTsExtensions, so they load by a computed specifier.
async function loadConfig(file: string): Promise<LoadedConfig> {
  const href = pathToFileURL(path.resolve(process.cwd(), file)).href;
  return (await import(/* @vite-ignore */ href)) as LoadedConfig;
}

const read = (file: string): string => readFileSync(path.resolve(process.cwd(), file), 'utf8');

/** Every file under `dir` (relative to the repo root) whose name ends in `.ts`, as repo-relative paths. */
function tsFilesUnder(dir: string): string[] {
  const names = readdirSync(path.resolve(process.cwd(), dir), { recursive: true }) as string[];
  return names
    .filter((name) => name.endsWith('.ts'))
    .map((name) => `${dir}/${name.split(path.sep).join('/')}`)
    .sort();
}

// The scripts the gate and the fast check run directly, and the lifecycle scripts `npm ci` runs on the
// way in. A script reached from any of them, by a call or by an npm pre or post hook,
// runs inside the gate.
const GATE_SCRIPTS = ['test', 'test:unit', 'test:integration', 'check', 'gate'];
const GATE_ENTRIES = [...GATE_SCRIPTS, 'preinstall', 'install', 'postinstall', 'prepare'];
const TIMING_TEXT = /test:timing|vitest\.timing|tests\/timing|\.timing\.test/;

/** `node scripts/run-parallel.mjs <name>...` (#669): the runner `check` uses to run its steps side by side. */
const RUNNER_CALL = /^node\s+(?:\.\/)?scripts\/run-parallel\.mjs\s+(.+)$/;

/**
 * The script names one script text calls with `npm run <name>`, `npm test`, `npm start` and the like, and with the
 * runner: a segment `node scripts/run-parallel.mjs a b` calls `a` and `b`, so every walk below sees through it.
 */
function npmCalls(text: string): string[] {
  const called: string[] = [];
  for (const segment of text.split(/&&|\|\||[;|\n]/)) {
    const runner = RUNNER_CALL.exec(segment.trim());
    if (runner) {
      called.push(...runner[1].trim().split(/\s+/));
      continue;
    }
    const words = segment.trim().split(/\s+/);
    const at = words.indexOf('npm');
    if (at < 0) continue;
    const rest = words.slice(at + 1).filter((word) => !word.startsWith('-'));
    const [verb, name] = rest;
    if (verb === 'run' || verb === 'run-script' || verb === 'rum' || verb === 'urn') {
      if (name) called.push(name);
    } else if (verb === 'test' || verb === 'tst' || verb === 't') {
      called.push('test');
    } else if (verb === 'start' || verb === 'stop' || verb === 'restart') {
      called.push(verb);
    }
  }
  return called;
}

/** Every script reachable from `entries`: called by name, or a `pre<name>` or `post<name>` hook of a reached script. */
function scriptsReached(scripts: Record<string, string>, entries: string[]): Set<string> {
  const reached = new Set<string>();
  const visit = (name: string): void => {
    if (reached.has(name)) return;
    reached.add(name);
    for (const hook of [`pre${name}`, `post${name}`]) {
      if (scripts[hook] !== undefined) visit(hook);
    }
    for (const called of npmCalls(scripts[name] ?? '')) visit(called);
  };
  for (const entry of entries) visit(entry);
  return reached;
}

/** The reached scripts that are the timing run or whose text names it. */
function timingRuns(scripts: Record<string, string>, reached: Set<string>): string[] {
  return [...reached].filter((name) => name === 'test:timing' || TIMING_TEXT.test(scripts[name] ?? '')).sort();
}

const TIMING_FILE = 'tests/timing/x.timing.test.ts';

/**
 * True when any include pattern of a project matches a file under tests/timing.
 * A project with no `include` gets Vitest's default include, which matches it.
 */
function includesTimingFile(patterns: string[] | undefined): boolean {
  return (patterns ?? configDefaults.include).some((pattern) => path.posix.matchesGlob(TIMING_FILE, pattern));
}

function projectNamed(config: LoadedConfig, name: string): ProjectConfig {
  const project = config.default.test.projects.find((candidate) => candidate.test?.name === name);
  if (!project) throw new Error(`no project named ${name}`);
  return project;
}

describe('the include check is not vacuous', () => {
  it('matches a broad pattern and the timing pattern, and not the gate patterns', () => {
    expect(includesTimingFile(['tests/**/*.test.ts'])).toBe(true);
    expect(includesTimingFile(['tests/timing/**/*.timing.test.ts'])).toBe(true);
    expect(includesTimingFile(['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'])).toBe(false);
    // No include at all means Vitest's default include, which matches every test file.
    expect(includesTimingFile(undefined)).toBe(true);
    expect(includesTimingFile([])).toBe(false);
  });
});

describe('the gate runs no timing test (rule 5)', () => {
  it('no project of vitest.config.mts includes tests/timing', async () => {
    const { default: config } = await loadConfig('vitest.config.mts');
    const names = config.test.projects.map((project) => project.test?.name);
    expect(names).toEqual(['unit', 'integration']);
    for (const project of config.test.projects) {
      expect(includesTimingFile(project.test?.include), project.test?.name).toBe(false);
    }
  });

  it('the scripts the gate runs name neither test:timing nor the timing config', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    for (const name of GATE_SCRIPTS) {
      expect(scripts[name], name).toBeDefined();
      expect(scripts[name], name).not.toContain('test:timing');
      expect(scripts[name], name).not.toContain('vitest.timing');
    }
  });

  it('no script the gate reaches, through a call, a pre or post hook or an install step, runs the timing tests', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const reached = scriptsReached(scripts, GATE_ENTRIES);
    // The walk follows the real scripts: the gate's own steps are in it.
    for (const step of ['lint', 'typecheck', 'db:up', 'test', 'test:e2e']) {
      expect(reached.has(step), step).toBe(true);
    }
    expect(timingRuns(scripts, reached)).toEqual([]);
  });

  it('the required CI workflow does not run the timing tests', () => {
    expect(read('.github/workflows/gate.yml')).not.toMatch(/test:timing|vitest\.timing/);
  });
});

describe('npm run test:timing', () => {
  it('runs the timing config and nothing else', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(scripts['test:timing']).toBe('vitest run --config vitest.timing.config.mts');
  });

  it('includes only tests/timing, one worker, one file at a time', async () => {
    const config = await loadConfig('vitest.timing.config.mts');
    expect(config.default.test.projects).toHaveLength(1);
    const { test } = projectNamed(config, 'timing');
    expect(test?.include).toEqual(['tests/timing/**/*.timing.test.ts']);
    expect(includesTimingFile(test?.include)).toBe(true);
    expect(test?.maxWorkers).toBe(1);
    expect(test?.fileParallelism).toBe(false);
  });

  it('sets up the database the way the integration project does', async () => {
    const gate = projectNamed(await loadConfig('vitest.config.mts'), 'integration');
    const timing = projectNamed(await loadConfig('vitest.timing.config.mts'), 'timing');
    expect(timing.test?.globalSetup).toEqual(gate.test?.globalSetup);
    expect(timing.test?.setupFiles).toEqual(gate.test?.setupFiles);
    expect(timing.resolve?.alias).toEqual(gate.resolve?.alias);
    // Not empty on both sides, or the equalities above prove nothing.
    expect(timing.test?.globalSetup?.length).toBeGreaterThan(0);
    expect(timing.test?.setupFiles?.length).toBeGreaterThan(0);
    expect(Object.keys(timing.resolve?.alias ?? {}).length).toBeGreaterThan(0);
  });
});

describe('the script check is not vacuous', () => {
  const timing = 'vitest run --config vitest.timing.config.mts';
  const clean: Record<string, string> = {
    lint: 'eslint .',
    test: 'vitest run',
    'test:unit': 'vitest run --project unit',
    'test:e2e': 'playwright test',
    gate: 'npm run lint && npm test && npm run test:e2e',
    'test:timing': timing,
  };
  const offending: [string, Record<string, string>][] = [
    ['a direct call in the gate', { ...clean, gate: `${clean.gate} && npm run test:timing` }],
    ['a pre hook of test', { ...clean, pretest: 'npm run test:timing' }],
    ['a post hook of test', { ...clean, posttest: 'npm run test:timing' }],
    ['a post hook of the gate', { ...clean, postgate: 'npm run test:timing' }],
    ['a script another gate script calls', { ...clean, lint: 'npm run check', check: 'npm run test:timing' }],
    ['a hook of a script another gate script calls', { ...clean, lint: 'npm run check', precheck: 'npm run test:timing' }],
    ['the timing config written into a step', { ...clean, lint: `eslint . && ${timing}` }],
    ['npm with a flag before run', { ...clean, gate: 'npm --silent run check', check: 'npm run test:timing' }],
    ['an install step', { ...clean, postinstall: 'npm run test:timing' }],
    [
      'a script the side-by-side runner calls',
      { ...clean, check: 'npm run db:up && node scripts/run-parallel.mjs lint timing', timing: 'npm run test:timing' },
    ],
  ];

  it.each(offending)('finds the timing run in %s', (_name, scripts) => {
    expect(timingRuns(scripts, scriptsReached(scripts, GATE_ENTRIES))).not.toEqual([]);
  });

  it('finds nothing in scripts that never reach it, even when test:timing exists', () => {
    expect(timingRuns(clean, scriptsReached(clean, GATE_ENTRIES))).toEqual([]);
    const unreached = { ...clean, bench: 'npm run test:timing', pretiming: 'npm run lint' };
    expect(timingRuns(unreached, scriptsReached(unreached, GATE_ENTRIES))).toEqual([]);
  });
});

/**
 * The leaf scripts a script runs, in order: every `npm run <name>` and `npm test` call
 * expanded depth first, a script with no npm call being a leaf. A cycle, or a call to a
 * script that does not exist, throws.
 */
function steps(scripts: Record<string, string>, name: string, trail: string[] = []): string[] {
  if (trail.includes(name)) throw new Error(`script cycle: ${[...trail, name].join(' -> ')}`);
  const text = scripts[name];
  if (text === undefined) throw new Error(`no script named ${name}`);
  const called = npmCalls(text);
  if (called.length === 0) return [name];
  return called.flatMap((next) => steps(scripts, next, [...trail, name]));
}

/** One `&&` segment that is an npm call and nothing else: `npm run <name>` or `npm test`. */
const NPM_ONLY_SEGMENT = /^npm (?:run [A-Za-z0-9:_.-]+|test)$/;

/** The `&&` segments of a script text that are not a bare npm call; any `;`, `||`, `|` or newline lands inside one. */
function nonNpmSegments(text: string): string[] {
  return text.split('&&').map((segment) => segment.trim()).filter((segment) => !NPM_ONLY_SEGMENT.test(segment));
}

describe('npm run check is the first part of the gate (0006 rule 8, issue #338)', () => {
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  const checkSteps = ['db:up', 'lint', 'typecheck', 'test'];

  it('runs db:up, then lint, typecheck and test (side by side, amendment 2026-12-12)', () => {
    expect(steps(scripts, 'check')).toEqual(checkSteps);
  });

  it('reaches no image build, no e2e run, no server and no Playwright, even through a hook', () => {
    const reached = scriptsReached(scripts, ['check']);
    for (const name of ['stack:up', 'test:e2e', 'test:e2e:install', 'build', 'dev']) {
      expect(reached.has(name), name).toBe(false);
    }
    for (const name of reached) {
      expect(scripts[name] ?? '', name).not.toMatch(/playwright|--build/);
    }
    // Nothing else is reached either: a pre or post hook added to a step would run in the check.
    expect([...reached].sort()).toEqual(['check', ...checkSteps].sort());
  });

  it('runs all of Vitest: test is `vitest run`, with no project, filter or changed-files flag', () => {
    expect(scripts.test).toBe('vitest run');
  });

  it('is what gate starts with, then the e2e run, which starts and removes its own stack (#363)', () => {
    expect(steps(scripts, 'gate')).toEqual([...steps(scripts, 'check'), 'test:e2e']);
    // The comparison holds real steps, or two empty lists would pass.
    expect(steps(scripts, 'gate').length).toBe(5);
  });

  it('reaches no development-stack script, and the e2e script is Playwright alone', () => {
    // The e2e step builds, starts and removes its own Compose project, the development project's name followed
    // by `-e2e` (global setup and teardown), so a gate that also ran stack:up would rebuild and start the development app for nothing.
    const reached = scriptsReached(scripts, ['gate']);
    expect(reached.has('stack:up')).toBe(false);
    expect(reached.has('stack:down')).toBe(false);
    // The e2e entry is what the pin above counts as one step: Playwright and nothing else.
    expect(scripts['test:e2e']).toBe('playwright test');
  });

  it('gate joins its steps with && and nothing else, each an npm call', () => {
    expect(scripts.gate).toBeDefined();
    expect(nonNpmSegments(scripts.gate)).toEqual([]);
  });

  it('check is exactly db:up and then the runner over lint, typecheck and test: its text is pinned, not its shape', () => {
    // The runner is the one command of the line that is not an npm call, so the exact text stands for the old
    // "bare npm calls joined by &&" pin: no `;`, `||`, pipe or other command can join the step list.
    expect(scripts.check).toBe('npm run db:up && node scripts/run-parallel.mjs lint typecheck test');
  });
});

describe('the check-step helpers are not vacuous', () => {
  const synthetic: Record<string, string> = { a: 'npm run b && npm test', b: 'eslint .', test: 'vitest run' };

  it('steps expands calls depth first into leaves', () => {
    expect(steps(synthetic, 'a')).toEqual(['b', 'test']);
    expect(steps({ ...synthetic, c: 'npm run a && npm run b' }, 'c')).toEqual(['b', 'test', 'b']);
  });

  it('steps throws on a cycle and on a call to a missing script', () => {
    expect(() => steps({ ...synthetic, b: 'npm run b' }, 'a')).toThrow(/cycle/);
    expect(() => steps({ ...synthetic, b: 'npm run c' }, 'a')).toThrow(/cycle|no script named c/);
    expect(() => steps({ ...synthetic, a: 'npm run missing' }, 'a')).toThrow(/no script named missing/);
  });

  it('a gate that drops the e2e step, or still reaches stack:up, differs from what the pins above expect (#363)', () => {
    const gateOf = (gate: string, extra: Record<string, string> = {}): Record<string, string> => ({
      check: 'npm run lint && npm test',
      lint: 'eslint .',
      test: 'vitest run',
      'test:e2e': 'playwright test',
      'stack:up': 'docker compose up -d --build --wait',
      gate,
      ...extra,
    });
    const expected = ['lint', 'test', 'test:e2e'];
    expect(steps(gateOf('npm run check && npm run test:e2e'), 'gate')).toEqual(expected);
    expect(steps(gateOf('npm run check'), 'gate')).not.toEqual(expected);
    expect(steps(gateOf('npm run test:e2e'), 'gate')).not.toEqual(expected);
    expect(steps(gateOf('npm run check && npm run stack:up && npm run test:e2e'), 'gate')).not.toEqual(expected);
    // A reach through a pre hook counts, as scriptsReached follows hooks.
    expect(scriptsReached(gateOf('npm run check && npm run test:e2e'), ['gate']).has('stack:up')).toBe(false);
    expect(scriptsReached(gateOf('npm run check && npm run stack:up'), ['gate']).has('stack:up')).toBe(true);
    expect(scriptsReached(gateOf('npm run check', { 'pretest:e2e': 'npm run stack:up' }), ['gate']).has('stack:up')).toBe(false);
    expect(scriptsReached(gateOf('npm run check && npm run test:e2e', { 'pretest:e2e': 'npm run stack:up' }), ['gate']).has('stack:up')).toBe(true);
  });

  it('nonNpmSegments accepts a chain of npm calls and finds a raw command, a semicolon, an or and a pipe', () => {
    expect(nonNpmSegments('npm run lint && npm run db:up && npm test')).toEqual([]);
    expect(nonNpmSegments('npm run lint && docker compose up')).toEqual(['docker compose up']);
    expect(nonNpmSegments('npm run lint; npm run db:up && npm test')).toEqual(['npm run lint; npm run db:up']);
    expect(nonNpmSegments('npm run lint || npm test')).toEqual(['npm run lint || npm test']);
    expect(nonNpmSegments('npm run lint && npm test | tee out')).toEqual(['npm test | tee out']);
  });
});

/** A comment of a TypeScript source: its text without the delimiters, its 1-based line, and whether it is a block comment. */
type SourceComment = { text: string; line: number; block: boolean };

/**
 * Every real comment of a source. The parser tells a comment from the text of a
 * string or a regex, so a sample directive inside a string is not a directive, which
 * is also what ESLint reads.
 */
function commentsOf(source: string): SourceComment[] {
  const file = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const seen = new Set<number>();
  const found: SourceComment[] = [];
  const take = (ranges: ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      if (seen.has(range.pos)) continue;
      seen.add(range.pos);
      const raw = source.slice(range.pos, range.end);
      const block = range.kind === ts.SyntaxKind.MultiLineCommentTrivia;
      found.push({
        text: block ? raw.slice(2, -2) : raw.slice(2),
        line: file.getLineAndCharacterOfPosition(range.pos).line + 1,
        block,
      });
    }
  };
  const visit = (node: ts.Node): void => {
    take(ts.getLeadingCommentRanges(source, node.getFullStart()));
    take(ts.getTrailingCommentRanges(source, node.getEnd()));
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  return found;
}

// The one directive that may switch the clock rule off (0006, rule 2): a line comment,
// `// eslint-disable-next-line no-restricted-syntax -- clock: <reason>`, for that rule
// alone, with a reason of at least ten characters. ESLint also honours the block form
// `/* eslint-disable-next-line ... */`; the rule does not give it, so it is refused.
const CLOCK_DIRECTIVE = /^eslint-disable-next-line no-restricted-syntax -- clock: \S[\s\S]{8,}\S$/;

function isClockDirective(comment: SourceComment): boolean {
  return !comment.block && CLOCK_DIRECTIVE.test(comment.text.trim());
}

/**
 * The comments that could switch off `no-restricted-syntax`, the clock rule, without
 * being the one allowed directive: a directive naming the rule in any other form, a
 * directive naming no rule (it covers all of them), a file-level `eslint-disable`, and
 * an inline `eslint no-restricted-syntax: off` configuration comment.
 */
function clockDirectiveOffenders(source: string): SourceComment[] {
  return commentsOf(source).filter((comment) => {
    const text = comment.text.trim();
    const directive = /^eslint-disable(?:-next-line|-line)?(?![\w-])([\s\S]*)$/.exec(text);
    if (directive) {
      const names = directive[1]
        .split(/\s-{2,}\s/)[0]
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);
      const coversTheRule = names.length === 0 || names.includes('no-restricted-syntax');
      return coversTheRule && !isClockDirective(comment);
    }
    return /^eslint\s/.test(text) && text.includes('no-restricted-syntax');
  });
}

const CLOCK_RULE_DIRS = ['tests/unit', 'tests/integration', 'tests/support'];

describe('the directive guard is not vacuous', () => {
  const comment = (text: string): string => `${text}\nexport const x = 1;\n`;

  it.each([
    ['no reason', '// eslint-disable-next-line no-restricted-syntax'],
    ['a reason that is not a clock reason', '// eslint-disable-next-line no-restricted-syntax -- a stored time'],
    ['a clock reason under ten characters', '// eslint-disable-next-line no-restricted-syntax -- clock: short'],
    ['the same-line form', '// eslint-disable-line no-restricted-syntax -- clock: a reason long enough to count'],
    ['a file-level directive', '/* eslint-disable no-restricted-syntax */'],
    ['a file-level directive with a clock reason', '/* eslint-disable no-restricted-syntax -- clock: a reason long enough to count */'],
    ['a directive naming no rule, which covers every rule', '/* eslint-disable */'],
    ['a next-line directive naming no rule', '// eslint-disable-next-line'],
    ['the next-line form as a block comment', '/* eslint-disable-next-line no-restricted-syntax -- clock: a reason long enough to count */'],
    ['the next-line form as a block comment on its own lines', '/*\n eslint-disable-next-line no-restricted-syntax -- clock: a reason long enough to count\n */'],
    ['a rule list','// eslint-disable-next-line no-console, no-restricted-syntax -- clock: a reason long enough to count'],
    ['an inline configuration that turns the rule off', '/* eslint no-restricted-syntax: off */'],
    ['an inline configuration with an array', '/* eslint no-restricted-syntax: ["off"] */'],
  ])('flags %s', (_name, text) => {
    expect(clockDirectiveOffenders(comment(text))).toHaveLength(1);
  });

  it.each([
    ['the allowed directive', '// eslint-disable-next-line no-restricted-syntax -- clock: a stored time is checked within a minute'],
    ['a directive for another rule', '// eslint-disable-next-line react/no-children-prop'],
    ['an enable comment', '/* eslint-enable no-restricted-syntax */'],
    ['a plain comment that names the rule', '// no-restricted-syntax is the clock rule'],
  ])('lets %s through', (_name, text) => {
    expect(clockDirectiveOffenders(comment(text))).toEqual([]);
  });

  it('reads comments, not text: a directive inside a string or a template is not one', () => {
    const source = [
      "export const a = '// eslint-disable-next-line no-restricted-syntax';",
      'export const b = `/* eslint-disable */`;',
      '',
    ].join('\n');
    expect(commentsOf(source)).toEqual([]);
    expect(clockDirectiveOffenders(source)).toEqual([]);
  });

  it('finds a directive that sits before a closing brace or inside an expression', () => {
    const source = ['function f() {', '  return g(', '    // eslint-disable-next-line no-restricted-syntax', '    1,', '  );', '  // eslint-disable', '}', ''].join('\n');
    expect(clockDirectiveOffenders(source).map((offender) => offender.line)).toEqual([3, 6]);
  });
});

// Parsing every test file takes about a second (0006, rule 4: a hang guard over ten times that).
const SCAN_TIMEOUT = 30_000;

describe('the clock rule has one escape hatch (0006, rule 2)', () => {
  it('every directive in a unit, integration or support file that could switch the rule off is the next-line form with a clock reason', () => {
    const files = CLOCK_RULE_DIRS.flatMap(tsFilesUnder);
    // The scan sees the files, or an empty list would pass.
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.flatMap((file) =>
      clockDirectiveOffenders(read(file)).map((offender) => `${file}:${offender.line}: ${offender.text.trim()}`),
    );
    expect(offenders).toEqual([]);
  }, SCAN_TIMEOUT);

  it('the scan finds the directives the tests carry today', () => {
    const allowed = CLOCK_RULE_DIRS.flatMap(tsFilesUnder).flatMap((file) =>
      commentsOf(read(file)).filter(isClockDirective),
    );
    expect(allowed.length).toBeGreaterThan(0);
  }, SCAN_TIMEOUT);
});

/** The values of every `retries:` entry of a Playwright config that are not `0`. */
function retriesAboveZero(text: string): string[] {
  return [...text.matchAll(/\bretries\s*:\s*([^,}\n]+)/g)].map((match) => match[1].trim()).filter((value) => value !== '0');
}

/**
 * The lines of a workflow, comments left out, that retry a step or a job or set
 * `continue-on-error`. A shell `||` that swallows a command is a different check, made
 * below (`swallowingLines`), because one job is allowed it.
 */
function retryLines(workflow: string): string[] {
  return workflow
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('#'))
    .filter((line) => /retr(?:y|ies)|\bre-?run\b|continue-on-error/i.test(line));
}

/** The places in a test source that ask for a retry: an option, a configure call, a setter. */
function retryOptions(source: string): string[] {
  return [...source.matchAll(/\bretr(?:y|ies)\s*:|\.retry\s*\(|\bsetRetries\b|\bretries\s*=/g)].map((match) => match[0]);
}

describe('no automatic retries (rule 6)', () => {
  it('neither Vitest config sets retry, at the top, in a project or anywhere in its text', async () => {
    for (const file of ['vitest.config.mts', 'vitest.timing.config.mts']) {
      const { default: config } = await loadConfig(file);
      expect(config.test.retry, file).toBeUndefined();
      for (const project of config.test.projects) expect(project.test?.retry, `${file} ${project.test?.name}`).toBeUndefined();
      expect(read(file), file).not.toMatch(/\bretry\b/);
    }
  });

  it('playwright.config.ts sets no retries above 0', () => {
    expect(retriesAboveZero(read('playwright.config.ts'))).toEqual([]);
  });

  it('no script passes a retry flag to a runner', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    for (const [name, text] of Object.entries(scripts)) expect(text, name).not.toMatch(/--retr(?:y|ies)\b/);
  });

  it('no workflow retries a step or a job, or sets continue-on-error', () => {
    const dir = path.resolve(process.cwd(), '.github/workflows');
    const files = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name));
    expect(files).toEqual(expect.arrayContaining(['gate.yml', 'gate-repeat.yml']));
    for (const file of files) expect(retryLines(readFileSync(path.join(dir, file), 'utf8')), file).toEqual([]);
  });

  it('no test file asks for a retry, with an option, configure(), a setter or an assignment', () => {
    const self = 'tests/unit/gate-determinism.test.ts';
    const files = ['tests/unit', 'tests/integration', 'tests/support', 'tests/e2e', 'tests/timing']
      .filter((dir) => existsSync(path.resolve(process.cwd(), dir)))
      .flatMap(tsFilesUnder)
      .filter((file) => file !== self);
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.flatMap((file) => retryOptions(read(file)).map((match) => `${file}: ${match}`));
    expect(offenders).toEqual([]);
  }, SCAN_TIMEOUT);

  it('the checks above can fail', () => {
    expect(retriesAboveZero('export default defineConfig({ retries: 2, use: {} });')).toEqual(['2']);
    expect(retriesAboveZero('export default defineConfig({ retries: process.env.CI ? 2 : 0 });')).toEqual(['process.env.CI ? 2 : 0']);
    expect(retriesAboveZero('export default defineConfig({ retries: 0 });')).toEqual([]);
    expect(retriesAboveZero('export default defineConfig({ workers: 1 });')).toEqual([]);
    expect(retryLines('steps:\n  - uses: nick-fields/retry@v3\n')).toHaveLength(1);
    expect(retryLines('steps:\n  - run: npm test\n    continue-on-error: true\n')).toHaveLength(1);
    expect(retryLines('steps:\n  - run: gh run rerun --failed\n')).toHaveLength(1);
    expect(retryLines('# no retries here\nsteps:\n  - run: npm test\n')).toEqual([]);
    expect(retryOptions("test.describe.configure({ retries: 2 });")).toHaveLength(1);
    expect(retryOptions("describe('x', { retry: 3 }, () => {});")).toHaveLength(1);
    expect(retryOptions("vi.setConfig({ retry: 1 }); test.retry(2);")).toHaveLength(2);
    expect(retryOptions("it('works', () => { expect(retried).toBe(1); });")).toEqual([]);
  });
});

// The manual workflow gate-repeat.yml (run 2026-11-23-gate-repeat-workflow, issue #349;
// design: run 2026-11-23-no-clock-in-gate, 02-design § CI repetition, choice L15). The
// workflows are read as text, line by line, with no YAML parser (js-yaml is only a
// transitive dependency): a job is the block two spaces in under `jobs:`, a job setting
// the block four spaces in, a step a list item under `steps:`. Comment lines are left out.
// What text cannot see (an expression, an anchor, a script that swallows a failure with
// no `||`) is named in the run report, not here.

const GATE_FILE = 'gate.yml';
const REPEAT_FILE = 'gate-repeat.yml';
/** The one job that may swallow a failing command: it measures and reports, it does not gate. */
const TIMING_JOB = `${REPEAT_FILE}#timing`;

const workflowFiles = (): string[] =>
  readdirSync(path.resolve(process.cwd(), '.github/workflows'))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
const workflowText = (file: string): string => read(`.github/workflows/${file}`);

/** The lines of a workflow that are not blank and not comments, trailing space removed. */
function codeLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

const indentOf = (line: string): number => line.length - line.trimStart().length;
const unquote = (value: string): string => value.trim().replace(/^(["'])(.*)\1$/, '$2');

type Block = { key: string; inline: string; body: string[] };

/** The `key:` entries exactly `indent` spaces in, each with its inline value and the lines below it. */
function blocksAt(lines: string[], indent: number): Block[] {
  const entry = new RegExp(`^ {${indent}}(?! )["']?([\\w.-]+)["']?\\s*:(?:\\s+(.*))?$`);
  const blocks: Block[] = [];
  for (const line of lines) {
    const match = entry.exec(line);
    if (match) blocks.push({ key: match[1], inline: (match[2] ?? '').trim(), body: [] });
    else blocks.at(-1)?.body.push(line);
  }
  return blocks;
}

type Job = { id: string; body: string[]; keys: Block[] };

function jobsOf(workflow: string): Job[] {
  const jobs = blocksAt(codeLines(workflow), 0).find((block) => block.key === 'jobs');
  if (!jobs) throw new Error('the workflow has no jobs: block');
  return blocksAt(jobs.body, 2).map((job) => ({ id: job.key, body: job.body, keys: blocksAt(job.body, 4) }));
}

function jobNamed(workflow: string, id: string): Job {
  const job = jobsOf(workflow).find((candidate) => candidate.id === id);
  if (!job) throw new Error(`no job named ${id}`);
  return job;
}

/** The name GitHub shows for the job's check: its `name:`, or its id when it has none. */
function checkNameOf(job: Job): string {
  return unquote(job.keys.find((key) => key.key === 'name')?.inline ?? '') || job.id;
}

/** The events that start a workflow, from any of the forms `on:` takes: a scalar, a flow list, a block list, a map. */
function triggersOf(workflow: string): string[] {
  const on = blocksAt(codeLines(workflow), 0).find((block) => block.key === 'on');
  if (!on) throw new Error('the workflow has no on: block');
  if (on.inline) {
    const flow = /^\[(.*)\]$/.exec(on.inline);
    return (flow ? flow[1].split(',') : [on.inline]).map(unquote).filter(Boolean);
  }
  const base = Math.min(...on.body.map(indentOf));
  return on.body
    .filter((line) => indentOf(line) === base)
    .map((line) => /^\s*(?:-\s+)?["']?([\w-]+)["']?\s*(?::|$)/.exec(line)?.[1] ?? line.trim());
}

/** The steps of a job, each as its lines with the list indent taken off. */
function stepsOf(job: Job): string[][] {
  const lines = job.keys.find((key) => key.key === 'steps')?.body ?? [];
  if (lines.length === 0) throw new Error(`job ${job.id} has no steps`);
  const itemIndent = indentOf(lines[0]);
  const steps: string[][] = [];
  for (const line of lines) {
    if (indentOf(line) === itemIndent && line.trimStart().startsWith('- ')) steps.push([]);
    steps.at(-1)?.push(line.slice(itemIndent));
  }
  return steps;
}

// The one way a copy's steps may differ from the gate job's: its checkout takes the
// commit `plan` resolved, so the `pr` input tests that pull request's merge commit.
const COPY_REF_LINES = ['with:', 'ref: ${{ needs.plan.outputs.ref }}'];

/** The copy job's steps with the allowed difference taken out of the checkout step; `removed` counts where it was. */
function withoutCopyRef(steps: string[][]): { steps: string[][]; removed: number } {
  let removed = 0;
  const kept = steps.map((step) => {
    const rest = step.slice(1);
    const isCheckout = /^- uses: actions\/checkout@/.test(step[0]);
    if (isCheckout && rest.length === COPY_REF_LINES.length && rest.every((line, at) => line.trim() === COPY_REF_LINES[at])) {
      removed += 1;
      return step.slice(0, 1);
    }
    return step;
  });
  return { steps: kept, removed };
}

// What a job is, apart from the steps and apart from who it is: a copy and the gate job
// must agree on the runner, the timeout and anything else set on the job.
const JOB_IDENTITY_KEYS = ['name', 'needs', 'strategy'];

function jobSettings(job: Job): Record<string, string[]> {
  return Object.fromEntries(
    job.keys
      .filter((key) => key.key !== 'steps' && !JOB_IDENTITY_KEYS.includes(key.key))
      .map((key) => [key.key, [key.inline, ...key.body]]),
  );
}

const timeoutOf = (job: Job): number => Number(job.keys.find((key) => key.key === 'timeout-minutes')?.inline);

// The ways a workflow line lets a failing command pass: a shell `||`, `continue-on-error`,
// `set +e`, a trailing `; true`, `; :` or `; exit 0`, a bare `exit 0`, and a custom
// `shell:` with `{0}`, which drops the default `-e`. A `||` inside `${{ }}` is an
// expression, not a shell, and is not one.
const SWALLOWS = [/\|\|/, /continue-on-error/i, /\bset\s+\+e\b/, /;\s*(?:true|:|exit\s+0)\s*$/, /^\s*exit\s+0\b/, /\bshell\s*:.*\{0\}/];

function swallowingLines(lines: string[]): string[] {
  return lines
    .filter((line) => {
      const shell = line.replace(/\$\{\{.*?\}\}/g, '');
      return SWALLOWS.some((pattern) => pattern.test(shell));
    })
    .map((line) => line.trim());
}

// The swallowing lines allowed outside the timing job, by `file#job`. `plan` reads the
// pull request's merge ref with `git ls-remote`; a failing call leaves `sha` empty, and
// the next line fails the job on anything that is not a 40-hex commit.
const SWALLOW_ALLOWED: Record<string, string[]> = {
  [`${REPEAT_FILE}#plan`]: [
    `sha="$(git ls-remote "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" "refs/pull/$PR/merge" | cut -f1)" || sha=''`,
  ],
};

/**
 * The three working jobs of gate.yml (#340), each with the gate-repeat job that copies it: the copy runs the
 * same steps, so a repeat of the gate exercises what CI exercises. `gate` is the fourth job of gate.yml, the
 * aggregator and the required check, and it has no copy.
 */
const PAIRS = [
  ['static', 'copy-static'],
  ['integration', 'copy-integration'],
  ['e2e', 'copy-e2e'],
] as const;
const AGGREGATOR = 'gate';

/** The `npm run` scripts each working job runs, in order: the leaves of the local gate, spread over three jobs. */
const NPM_RUNS: Record<string, string[]> = {
  static: ['env:init', 'lint', 'typecheck', 'test:unit'],
  integration: ['env:init', 'db:up', 'test:integration'],
  e2e: ['env:init', 'test:e2e'],
};

const gateJobIds = (): string[] => jobsOf(workflowText(GATE_FILE)).map((job) => job.id);
const gateJobOf = (id: string): Job => jobNamed(workflowText(GATE_FILE), id);
const copyJobOf = (id: string): Job => jobNamed(workflowText(REPEAT_FILE), id);

/** The script names a job's steps run, in order: one per `run: npm run <name>` line. */
function npmRunNames(job: Job): string[] {
  return stepsOf(job)
    .flat()
    .flatMap((line) => {
      const match = /^run: npm run ([\w:.-]+)$/.exec(line.trim().replace(/^- /, ''));
      return match ? [match[1] ?? ''] : [];
    });
}

/** The lines that run the local gate or the local check as one command: CI calls the leaf scripts instead. */
const localEntryLines = (lines: string[]): string[] =>
  lines.filter((line) => /\bnpm run (?:gate|check)(?![\w:.-])/.test(line)).map((line) => line.trim());

describe('each working job of gate.yml and the job of gate-repeat.yml that copies it run the same steps', () => {
  it('every working job has a copy: the pairs are the jobs of gate.yml but the aggregator, in file order', () => {
    const working = gateJobIds().filter((id) => id !== AGGREGATOR);
    expect(working.length).toBeGreaterThan(0);
    expect(PAIRS.map(([id]) => id)).toEqual(working);
  });

  for (const [id, copyId] of PAIRS) {
    describe(`${id} and ${copyId}`, () => {
      const job = (): Job => gateJobOf(id);
      const copy = (): Job => copyJobOf(copyId);

      it(`${id} runs the npm scripts it is named for, in order`, () => {
        expect(npmRunNames(job())).toEqual(NPM_RUNS[id]);
      });

      it('its steps are the job steps, step by step, but for the ref its checkout takes', () => {
        const expected = stepsOf(job());
        const { steps, removed } = withoutCopyRef(stepsOf(copy()));
        expect(steps).toEqual(expected);
        // The allowed difference is there, once: without it `pr` would test the dispatched ref.
        expect(removed).toBe(1);
        // The comparison holds the steps the job is made of, or an empty pair would pass.
        expect(expected.length).toBeGreaterThan(5);
      });

      it('its runner, timeout and every other job setting equal the job, apart from name, needs and strategy', () => {
        const settings = jobSettings(job());
        expect(Object.keys(settings)).toEqual(expect.arrayContaining(['runs-on', 'timeout-minutes']));
        expect(jobSettings(copy())).toEqual(settings);
      });

      it('its timeout is the job timeout, a whole number of minutes', () => {
        expect(Number.isInteger(timeoutOf(job()))).toBe(true);
        expect(timeoutOf(copy())).toBe(timeoutOf(job()));
      });

      it('its check name is repeat <attempt> <part>', () => {
        expect(checkNameOf(copy())).toBe(`repeat \${{ matrix.attempt }} ${id}`);
      });
    });
  }

  it('neither workflow sets env or defaults for all its jobs, which would reach a copy and not its job, or the reverse', () => {
    for (const file of [GATE_FILE, REPEAT_FILE]) {
      const keys = blocksAt(codeLines(workflowText(file)), 0).map((block) => block.key);
      expect(keys, file).toContain('jobs');
      expect(keys, file).not.toContain('env');
      expect(keys, file).not.toContain('defaults');
    }
  });
});

describe("CI runs the local gate's steps, split over its jobs (#340)", () => {
  const scripts = (): Record<string, string> => (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;

  it('the scripts of static, integration and e2e are the steps of npm run gate, with test split into its two projects', () => {
    const ci = PAIRS.flatMap(([id]) => npmRunNames(gateJobOf(id)))
      .filter((name) => name !== 'env:init')
      .sort();
    const local = steps(scripts(), 'gate')
      .flatMap((name) => (name === 'test' ? ['test:unit', 'test:integration'] : [name]))
      .sort();
    // The comparison holds real steps, or two empty lists would pass.
    expect(local.length).toBe(6);
    expect(ci).toEqual(local);
  });

  it('test:unit and test:integration are the two Vitest projects, which together are all of `npm test`', () => {
    expect(scripts()['test:unit']).toBe('vitest run --project unit');
    expect(scripts()['test:integration']).toBe('vitest run --project integration');
  });

  it('no line of gate.yml runs npm run gate or npm run check: CI calls the leaf scripts', () => {
    const lines = codeLines(workflowText(GATE_FILE));
    // The scan sees the workflow, or an empty file would pass.
    expect(lines.length).toBeGreaterThan(20);
    expect(localEntryLines(lines)).toEqual([]);
  });

  it('the helpers can fail: they read a script name from a run line and find the local entry points', () => {
    const job = jobNamed(
      ['jobs:', '  a:', '    runs-on: x', '    steps:', '      - run: npm run lint', '      - name: T', '        run: npm run test:unit', '      - run: npx playwright test', '      - run: npm test'].join('\n'),
      'a',
    );
    expect(npmRunNames(job)).toEqual(['lint', 'test:unit']);
    for (const line of ['run: npm run gate', '- run: npm run check', 'run: npm run gate && echo', '  run: npm run check  ']) {
      expect(localEntryLines([line]), line).toEqual([line.trim()]);
    }
    for (const line of ['run: npm run gate:ci', 'run: npm run check:static', 'run: npm run lint', 'run: npm run gated', 'name: Gate']) {
      expect(localEntryLines([line]), line).toEqual([]);
    }
  });
});

describe('no copy can be mistaken for the required check', () => {
  it('gate.yml has the working jobs and then the aggregator gate, the one required check, and each id is its check name', () => {
    const jobs = jobsOf(workflowText(GATE_FILE));
    expect(jobs.map(checkNameOf)).toEqual(['static', 'integration', 'e2e', 'gate']);
    expect(jobs.map((job) => job.id)).toEqual(['static', 'integration', 'e2e', 'gate']);
  });

  it('gate-repeat.yml has plan, one copy job for each working job, and timing, and no job of it is named or called gate', () => {
    const jobs = jobsOf(workflowText(REPEAT_FILE));
    expect(jobs.map((job) => job.id)).toEqual(['plan', 'copy-static', 'copy-integration', 'copy-e2e', 'timing']);
    for (const job of jobs) {
      expect(job.id, `the id of ${job.id}`).not.toBe('gate');
      expect(checkNameOf(job), `the check name of ${job.id}`).not.toBe('gate');
    }
  });

  it('the workflow itself is not named gate', () => {
    const name = blocksAt(codeLines(workflowText(REPEAT_FILE)), 0).find((block) => block.key === 'name');
    expect(name, 'the workflow has a name').toBeDefined();
    expect(unquote(name?.inline ?? '')).not.toBe('gate');
  });
});

describe('gate-repeat can only be started by hand', () => {
  it('its only trigger is workflow_dispatch', () => {
    expect(triggersOf(workflowText(REPEAT_FILE))).toEqual(['workflow_dispatch']);
  });
});

describe('only the timing job may swallow a failing command or run the timing suite', () => {
  /** Every job of every workflow but the timing job, as `file#job`. */
  const otherJobs = (): { key: string; job: Job }[] =>
    workflowFiles()
      .flatMap((file) => jobsOf(workflowText(file)).map((job) => ({ key: `${file}#${job.id}`, job })))
      .filter(({ key }) => key !== TIMING_JOB);

  it('no other job has a line that lets a failure pass, bar the one allowed in plan', () => {
    const jobs = otherJobs();
    // The sweep reaches the gate job, the copy job and plan, or an empty list would pass.
    expect(jobs.map(({ key }) => key)).toEqual(
      expect.arrayContaining([
        `${GATE_FILE}#static`,
        `${GATE_FILE}#integration`,
        `${GATE_FILE}#e2e`,
        `${GATE_FILE}#${AGGREGATOR}`,
        `${REPEAT_FILE}#copy-static`,
        `${REPEAT_FILE}#copy-integration`,
        `${REPEAT_FILE}#copy-e2e`,
        `${REPEAT_FILE}#plan`,
      ]),
    );
    for (const { key, job } of jobs) expect(swallowingLines(job.body), key).toEqual(SWALLOW_ALLOWED[key] ?? []);
  });

  it('the swallow allowed in plan is followed by a check that fails the job on an empty or malformed commit', () => {
    const plan = jobNamed(workflowText(REPEAT_FILE), 'plan').body.map((line) => line.trim());
    const [allowed] = SWALLOW_ALLOWED[`${REPEAT_FILE}#plan`];
    const at = plan.indexOf(allowed);
    expect(at, 'the allowed line is in plan').toBeGreaterThanOrEqual(0);
    expect(plan[at + 1]).toMatch(/^if ! .*\$sha.*grep -Eq /);
    expect(plan.slice(at + 2, at + 4)).toContain('exit 1');
  });

  it('no other job runs, or names, the timing suite', () => {
    for (const { key, job } of otherJobs()) expect(job.body.filter((line) => TIMING_TEXT.test(line)), key).toEqual([]);
    const timing = jobNamed(workflowText(REPEAT_FILE), 'timing').body;
    expect(timing.some((line) => line.includes('npm run test:timing'))).toBe(true);
  });
});

// What the `pr` input tests, what the workflow may read or write, and how `plan` checks
// its inputs (run 2026-11-23-gate-repeat-workflow, CR-6 and CR-5). A public repository
// runs this workflow on a pull request's code, so a quiet edit here changes what a green
// repeat means or what that code is given.

const trimmed = (lines: string[]): string[] => lines.map((line) => line.trim());

/** The lines that write a step output, the job environment or the PATH, whatever the form. */
const outputWrites = (lines: string[]): string[] =>
  trimmed(lines).filter((line) => /GITHUB_OUTPUT|GITHUB_ENV|GITHUB_PATH|set-output/.test(line));

/** The lines that assign the shell variable `ref`. */
const refAssignments = (lines: string[]): string[] =>
  trimmed(lines).filter((line) => /^(?:(?:export|declare|local|typeset|readonly)\s+(?:-\S+\s+)?)?ref\+?=/.test(line));

/**
 * The problems with the checkouts of a job that must take plan's ref: each checkout
 * step that does not carry exactly that `with: ref`, and a job with no checkout at all.
 */
function checkoutRefProblems(job: Job): string[] {
  const checkouts = stepsOf(job).filter((step) => /^- uses: actions\/checkout@/.test(step[0]));
  if (checkouts.length === 0) return [`${job.id}: no checkout`];
  return checkouts
    .filter((step) => JSON.stringify(trimmed(step.slice(1))) !== JSON.stringify(COPY_REF_LINES))
    .map((step) => `${job.id}: ${trimmed(step).join(' | ')}`);
}

/**
 * The pattern a plan line `if ! [[ $<name> =~ ^...$ ]]; then` tests, as a JavaScript
 * RegExp, or null when no line checks the variable that way. Bash `=~` and JavaScript
 * without the `m` flag both anchor `^` and `$` to the whole value, newlines included.
 */
function wholeValueCheck(lines: string[], name: string): RegExp | null {
  for (const line of trimmed(lines)) {
    const match = new RegExp(`^if ! \\[\\[ \\$${name} =~ (\\^\\S*\\$) \\]\\]; then$`).exec(line);
    if (match) return new RegExp(match[1]);
  }
  return null;
}

/** The lines that hand an input to `grep`, which matches line by line and so passes a value any one line of which matches. */
const inputGrepLines = (lines: string[]): string[] =>
  trimmed(lines).filter((line) => /\bgrep\b/.test(line) && /\$\{?(?:RUNS|PR)\}?(?![\w])/.test(line));

describe('what the pr input tests', () => {
  const plan = (): string[] => jobNamed(workflowText(REPEAT_FILE), 'plan').body;

  it('plan sets its ref output from one place: the validated merge commit, or empty', () => {
    const lines = trimmed(plan());
    // Nothing else writes an output, the environment or the PATH.
    expect(outputWrites(plan())).toEqual([
      expect.stringMatching(/^echo "attempts=.*" >> "\$GITHUB_OUTPUT"$/),
      'echo "ref=$ref" >> "$GITHUB_OUTPUT"',
    ]);
    // `ref` is empty, or the sha: no other assignment, and the sha is set after its check.
    expect(refAssignments(plan())).toEqual(["ref=''", 'ref="$sha"']);
    const [allowed] = SWALLOW_ALLOWED[`${REPEAT_FILE}#plan`];
    const checked = lines.indexOf(allowed) + 3;
    expect(checked, 'the allowed line is in plan').toBeGreaterThanOrEqual(3);
    expect(lines.indexOf('exit 1', checked - 1), 'the sha check ends in exit 1').toBe(checked);
    expect(lines.indexOf('ref="$sha"')).toBeGreaterThan(checked);
  });

  it('plan hands its outputs on from its own step', () => {
    const job = jobNamed(workflowText(REPEAT_FILE), 'plan');
    const outputs = trimmed(job.keys.find((key) => key.key === 'outputs')?.body ?? []);
    expect(outputs).toEqual(['attempts: ${{ steps.plan.outputs.attempts }}', 'ref: ${{ steps.plan.outputs.ref }}']);
    expect(trimmed(job.body)).toContain('id: plan');
  });

  it('every checkout of the copy and timing jobs takes the ref plan resolved, so all test one commit', () => {
    const jobs = jobsOf(workflowText(REPEAT_FILE)).filter((job) => job.id !== 'plan');
    expect(jobs.map((job) => job.id)).toEqual(expect.arrayContaining(['copy-static', 'copy-integration', 'copy-e2e', 'timing']));
    for (const job of jobs) expect(checkoutRefProblems(job), job.id).toEqual([]);
  });
});

describe('plan checks its inputs as whole values', () => {
  const plan = (): string[] => jobNamed(workflowText(REPEAT_FILE), 'plan').body;
  const cases: [string, string[], string[]][] = [
    ['RUNS', ['1', '5', '10'], ['', '0', '11', '5.0', ' 5', 'abc', '5\nabc', 'abc\n5', '5\n', '\n5', '05']],
    ['PR', ['1', '42', '999999999'], ['0', '04', '1234567890', '7\n../../x', '42\n', '\n42', '1;echo pwned', '$(echo pwned)']],
  ];

  it.each(cases)('%s is tested with a bash [[ =~ ]] over the whole value, and the pattern takes and refuses what it should', (name, accepted, refused) => {
    const check = wholeValueCheck(plan(), name);
    expect(check, `a whole-value check of ${name}`).not.toBeNull();
    for (const value of accepted) expect(check?.test(value), JSON.stringify(value)).toBe(true);
    for (const value of refused) expect(check?.test(value), JSON.stringify(value)).toBe(false);
  });

  it('no input goes through grep, which would pass a value that has one matching line', () => {
    expect(inputGrepLines(plan())).toEqual([]);
  });

  it('each check fails the job with an error line before the input is used', () => {
    const lines = trimmed(plan());
    for (const name of ['RUNS', 'PR']) {
      const at = lines.findIndex((line) => line.startsWith(`if ! [[ $${name} =~`));
      expect(at, `the ${name} check is in plan`).toBeGreaterThanOrEqual(0);
      expect(lines[at + 1], name).toMatch(/^echo "::error title=gate-repeat::/);
      expect(lines[at + 2], name).toBe('exit 1');
    }
    // The checks come before the input's first use: the ls-remote and the matrix.
    const runsAt = lines.findIndex((line) => line.startsWith('if ! [[ $RUNS =~'));
    const prAt = lines.findIndex((line) => line.startsWith('if ! [[ $PR =~'));
    expect(prAt).toBeGreaterThan(runsAt);
    expect(lines.findIndex((line) => line.includes('git ls-remote'))).toBeGreaterThan(prAt);
    expect(lines.findIndex((line) => line.startsWith('echo "attempts='))).toBeGreaterThan(prAt);
  });
});

/** What is wrong with a workflow's permissions: not exactly one top-level `contents: read`, or any job setting its own. */
function permissionProblems(workflow: string): string[] {
  const problems: string[] = [];
  const top = blocksAt(codeLines(workflow), 0).filter((block) => block.key === 'permissions');
  if (top.length !== 1) problems.push(`${top.length} top-level permissions blocks`);
  else if (top[0].inline !== '' || JSON.stringify(trimmed(top[0].body)) !== JSON.stringify(['contents: read'])) {
    problems.push(`top-level permissions: ${[top[0].inline, ...trimmed(top[0].body)].join(' ').trim()}`);
  }
  for (const job of jobsOf(workflow)) {
    if (job.keys.some((key) => key.key === 'permissions')) problems.push(`job ${job.id} sets permissions`);
  }
  return problems;
}

/** The non-comment lines that name a secret, as `secrets.X`, `secrets['X']`, `secrets: inherit` or `${{ secrets }}`. */
const secretLines = (workflow: string): string[] => codeLines(workflow).filter((line) => /\bsecrets\b/.test(line));

/** What is wrong with a copy job's strategy: copies that stop each other or run one at a time, or a matrix not from `plan`. */
function strategyProblems(job: Job): string[] {
  const strategy = job.keys.find((key) => key.key === 'strategy');
  if (!strategy) return ['no strategy'];
  const lines = trimmed(strategy.body);
  const problems = ['fail-fast: false', 'matrix:', 'attempt: ${{ fromJSON(needs.plan.outputs.attempts) }}']
    .filter((line) => !lines.includes(line))
    .map((line) => `missing ${line}`);
  return [...problems, ...lines.filter((line) => line.startsWith('max-parallel')).map((line) => `sets ${line}`)];
}

describe('the manual workflow gets read access and no secret', () => {
  const text = (): string => workflowText(REPEAT_FILE);

  it('its top-level permissions are exactly contents: read, and no job sets its own', () => {
    expect(permissionProblems(text())).toEqual([]);
  });

  it('no line of it names a secret', () => {
    expect(secretLines(text())).toEqual([]);
  });
});

describe('gate.yml gets read access and no job sets its own (#340)', () => {
  it('its top-level permissions are exactly contents: read, and no job sets its own', () => {
    expect(permissionProblems(workflowText(GATE_FILE))).toEqual([]);
  });
});

/**
 * What is wrong with the aggregator job of gate.yml, one line each. A required check that is `skipped` counts as
 * passing, so the job must run always (`if: always()`), needs every working job, and fail on anything but
 * `success` (`failure`, `cancelled` and `skipped` alike). It is one `run` step with no action, and each result
 * reaches the shell through `env:`, never through `${{ }}` inside the script.
 */
function aggregatorProblems(job: Job, needIds: string[]): string[] {
  const problems: string[] = [];
  const needs = job.keys.find((key) => key.key === 'needs')?.inline ?? '';
  const flow = /^\[(.*)\]$/.exec(needs);
  if (!flow) problems.push(`needs is not a flow list: '${needs}'`);
  else {
    const listed = (flow[1] ?? '').split(',').map(unquote).filter(Boolean);
    for (const id of needIds) if (!listed.includes(id)) problems.push(`needs does not list ${id}`);
    for (const id of listed) if (!needIds.includes(id)) problems.push(`needs lists ${id}, which is not a working job`);
    for (const id of listed) if (listed.indexOf(id) !== listed.lastIndexOf(id)) problems.push(`needs lists ${id} twice`);
  }
  const condition = job.keys.find((key) => key.key === 'if')?.inline;
  if (condition !== 'always()') problems.push(`if is ${condition === undefined ? 'missing' : `'${condition}'`}, not always()`);
  if (!job.keys.some((key) => key.key === 'steps')) return [...problems, 'no steps'];
  const steps = stepsOf(job);
  if (steps.length !== 1) problems.push(`${steps.length} steps, expected exactly one`);
  const lines = steps.flat().map((line) => line.trim().replace(/^- /, ''));
  if (lines.some((line) => line.startsWith('uses:'))) problems.push('a step uses an action');
  if (!lines.includes('env:')) problems.push('no env: block');
  const vars = needIds.map((id) => id.toUpperCase().replaceAll('-', '_'));
  needIds.forEach((id, at) => {
    const line = `${vars[at]}: \${{ needs.${id}.result }}`;
    if (!lines.includes(line)) problems.push(`no env line '${line}'`);
  });
  const loop = `for result in ${vars.map((name) => `"$${name}"`).join(' ')}; do`;
  if (!lines.includes(loop)) problems.push(`no line '${loop}'`);
  const check = lines.indexOf('if [ "$result" != success ]; then');
  if (check < 0) problems.push("no line 'if [ \"$result\" != success ]; then'");
  else if (!lines.slice(check + 1, check + 3).includes('exit 1')) problems.push('the != success check does not exit 1');
  return problems;
}

describe('the aggregator job gate fails unless every working job succeeded (#340)', () => {
  it('needs every working job, runs always, and exits 1 on any result but success', () => {
    const needIds = gateJobIds().filter((id) => id !== AGGREGATOR);
    // The check is made against the working jobs, or an empty list would pass.
    expect(needIds.length).toBeGreaterThan(0);
    expect(aggregatorProblems(gateJobOf(AGGREGATOR), needIds)).toEqual([]);
  });

  describe('the aggregator check is not vacuous', () => {
    const base = [
      'jobs:',
      '  gate:',
      '    name: gate',
      '    needs: [static, integration, e2e]',
      '    if: always()',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 5',
      '    steps:',
      '      - name: Static, integration and e2e all succeeded',
      '        env:',
      '          STATIC: ${{ needs.static.result }}',
      '          INTEGRATION: ${{ needs.integration.result }}',
      '          E2E: ${{ needs.e2e.result }}',
      '        run: |',
      '          echo "static=$STATIC integration=$INTEGRATION e2e=$E2E"',
      '          for result in "$STATIC" "$INTEGRATION" "$E2E"; do',
      '            if [ "$result" != success ]; then',
      '              echo "::error title=gate::all three must be success."',
      '              exit 1',
      '            fi',
      '          done',
    ].join('\n');
    const ids = ['static', 'integration', 'e2e'];
    const problems = (text: string): string[] => aggregatorProblems(jobNamed(text, 'gate'), ids);
    const swap = (from: string, to: string): string => {
      expect(base, `the base text has ${from}`).toContain(from);
      return base.replace(from, to);
    };

    it('accepts the layout of the design', () => {
      expect(problems(base)).toEqual([]);
    });

    it('finds a job that does not always run, however it is written', () => {
      expect(problems(swap('    if: always()\n', ''))).toEqual(["if is missing, not always()"]);
      expect(problems(swap('if: always()', 'if: success()'))).toEqual(["if is 'success()', not always()"]);
      expect(problems(swap('if: always()', 'if: ${{ !cancelled() }}'))).toHaveLength(1);
      expect(problems(swap('if: always()', 'if: failure()'))).toHaveLength(1);
    });

    it('finds a needs list that misses a working job, adds another, is not a flow list or repeats one', () => {
      expect(problems(swap('[static, integration, e2e]', '[static, integration]'))).toEqual(['needs does not list e2e']);
      expect(problems(swap('[static, integration, e2e]', '[static, integration, e2e, lint]'))).toEqual([
        'needs lists lint, which is not a working job',
      ]);
      expect(problems(swap('[static, integration, e2e]', '[static, integration, e2e, e2e]'))).toHaveLength(2);
      expect(problems(swap('needs: [static, integration, e2e]', 'needs: static'))).toHaveLength(1);
      expect(problems(swap('    needs: [static, integration, e2e]\n', ''))).toHaveLength(1);
    });

    it('finds a result that is not in env, or not in the loop', () => {
      expect(problems(swap('          E2E: ${{ needs.e2e.result }}\n', ''))).toEqual(["no env line 'E2E: ${{ needs.e2e.result }}'"]);
      expect(problems(swap('          STATIC: ${{ needs.static.result }}', '          STATIC: ${{ needs.integration.result }}'))).toHaveLength(1);
      expect(problems(swap('"$STATIC" "$INTEGRATION" "$E2E"; do', '"$STATIC" "$INTEGRATION"; do'))).toHaveLength(1);
      expect(problems(swap('"$STATIC" "$INTEGRATION" "$E2E"; do', '"$E2E" "$STATIC" "$INTEGRATION"; do'))).toHaveLength(1);
    });

    it('finds a test that passes a cancelled or skipped job, and a failure that does not exit 1', () => {
      expect(problems(swap('!= success', '== failure'))).toHaveLength(1);
      expect(problems(swap('!= success', '!= failure'))).toHaveLength(1);
      expect(problems(swap('              exit 1\n', ''))).toEqual(['the != success check does not exit 1']);
    });

    it('finds a step that uses an action, a second step and a job with no steps', () => {
      expect(problems(swap('        run: |', '        uses: actions/checkout@v4\n        run: |'))).toEqual(['a step uses an action']);
      expect(problems(`${base}\n      - run: echo done`)).toEqual(['2 steps, expected exactly one']);
      expect(problems(['jobs:', '  gate:', '    needs: [static, integration, e2e]', '    if: always()'].join('\n'))).toEqual(['no steps']);
    });
  });
});

const LOCK_VERSION_EXPRESSION = "require('./package-lock.json').packages['node_modules/@playwright/test'].version";
const CACHE_PATH_LINE = 'path: ~/.cache/ms-playwright';
const CACHE_KEY_LINE = 'key: playwright-${{ runner.os }}-chromium-${{ steps.playwright.outputs.version }}';
const PLAYWRIGHT_INSTALL_LINE = 'run: npx playwright install --with-deps chromium';

/** The steps of a job as trimmed lines, the list dash taken off the first. */
const stepLines = (job: Job): string[][] => stepsOf(job).map((step) => trimmed(step).map((line) => line.replace(/^- /, '')));

/**
 * What is wrong with the Playwright browser cache in a job, one line each. In this order: a step that reads the
 * locked @playwright/test version from package-lock.json (not the range of package.json) and refuses anything
 * but x.y.z; the cache step with exactly the browser folder and a key made of that version, and no
 * `restore-keys`, which would restore an older revision; the one unconditional install; the e2e run.
 */
function playwrightCacheProblems(job: Job): string[] {
  const problems: string[] = [];
  const steps = stepLines(job);
  const find = (test: (lines: string[]) => boolean): number => steps.findIndex(test);
  const readAt = find((lines) => lines.includes('id: playwright'));
  const cacheAt = find((lines) => lines.includes('uses: actions/cache@v4'));
  const installAt = find((lines) => lines.includes(PLAYWRIGHT_INSTALL_LINE));
  const testAt = find((lines) => lines.includes('run: npm run test:e2e'));

  const versionStep = steps[readAt];
  if (!versionStep) problems.push('no step with id: playwright');
  else {
    if (!versionStep.some((line) => line.includes(LOCK_VERSION_EXPRESSION))) problems.push('the version step does not read the lock file version');
    const check = wholeValueCheck(versionStep, 'version');
    if (!check) problems.push('no whole-value check of $version');
    else {
      for (const value of ['1.64.1', '10.0.0']) if (!check.test(value)) problems.push(`the version check refuses ${JSON.stringify(value)}`);
      for (const value of ['', '^1.64.1', '1.64', '1.64.1\n', '\n1.64.1', 'latest']) {
        if (check.test(value)) problems.push(`the version check takes ${JSON.stringify(value)}`);
      }
    }
    const at = versionStep.findIndex((line) => line.startsWith('if ! [[ $version =~'));
    if (at >= 0 && !(versionStep[at + 1]?.startsWith('echo "::error') && versionStep[at + 2] === 'exit 1')) problems.push('the version check does not end in an error line and exit 1');
    if (!versionStep.includes('echo "version=$version" >> "$GITHUB_OUTPUT"')) problems.push('the version step does not set its version output');
  }

  const cache = steps[cacheAt];
  if (!cache) problems.push('no step uses actions/cache@v4');
  else {
    const withAt = cache.indexOf('with:');
    const withLines = withAt < 0 ? [] : cache.slice(withAt + 1);
    if (JSON.stringify(withLines) !== JSON.stringify([CACHE_PATH_LINE, CACHE_KEY_LINE])) problems.push(`the cache with: is '${withLines.join(' | ')}'`);
    if (cache.some((line) => line.startsWith('restore-keys'))) problems.push('the cache sets restore-keys');
  }
  if (installAt < 0) problems.push(`no step '${PLAYWRIGHT_INSTALL_LINE}'`);
  if (testAt < 0) problems.push("no step 'run: npm run test:e2e'");
  const at = [readAt, cacheAt, installAt, testAt];
  if (at.every((index) => index >= 0) && at.some((index, i) => i > 0 && index <= (at[i - 1] ?? 0))) {
    problems.push('the version, cache, install and e2e steps are not in that order');
  }
  return problems;
}

/** The `name:` line of the `with:` of each upload-artifact step of a job. */
function uploadArtifactNames(job: Job): string[] {
  return stepLines(job)
    .filter((lines) => lines.some((line) => line.startsWith('uses: actions/upload-artifact@')))
    .map((lines) => {
      const at = lines.indexOf('with:');
      return at < 0 ? '(no with:)' : (lines.slice(at + 1).find((line) => line.startsWith('name:')) ?? '(no name:)');
    });
}

/** The lines of a job that run Docker Compose, which in a job of the e2e run would address the development project. */
const dockerComposeLines = (job: Job): string[] => job.body.filter((line) => /\bdocker[ -]compose\b/.test(line)).map((line) => line.trim());

describe('the e2e job caches the Playwright browser on the locked version, and owns no Compose project (#340)', () => {
  const e2e = (): Job => gateJobOf('e2e');

  it('reads the locked version, caches ~/.cache/ms-playwright on it with no restore-keys, installs, then runs the e2e', () => {
    expect(playwrightCacheProblems(e2e())).toEqual([]);
  });

  it('the locked version the step reads is in package-lock.json, as x.y.z', () => {
    const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version?: string }> };
    expect(lock.packages['node_modules/@playwright/test']?.version).toMatch(/^\d+\.\d+\.\d+$/);
    // The path in the step is the one tested here.
    expect(LOCK_VERSION_EXPRESSION).toContain("packages['node_modules/@playwright/test'].version");
  });

  it('neither static nor integration names the cache action or Playwright', () => {
    for (const id of ['static', 'integration']) {
      expect(gateJobOf(id).body.filter((line) => /actions\/cache|playwright/i.test(line)), id).toEqual([]);
    }
  });

  it('the upload step on failure names its artifact by attempt, with gate when the job has no matrix', () => {
    expect(uploadArtifactNames(e2e())).toEqual(["name: playwright-test-results-${{ matrix.attempt || 'gate' }}-${{ github.run_attempt }}"]);
  });

  it('no line of it runs docker compose: the e2e global setup and teardown own the stack and its log', () => {
    // The scan sees the job, or an empty body would pass.
    expect(e2e().body.length).toBeGreaterThan(10);
    expect(dockerComposeLines(e2e())).toEqual([]);
  });

  describe('the cache, upload and compose checks are not vacuous', () => {
    const blocks: Record<string, string[]> = {
      checkout: ['      - uses: actions/checkout@v4'],
      read: [
        '      - name: Read the locked Playwright version',
        '        id: playwright',
        '        run: |',
        `          version="$(node -p "${LOCK_VERSION_EXPRESSION}")"`,
        '          if ! [[ $version =~ ^[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then',
        '            echo "::error title=gate::no locked @playwright/test version in package-lock.json."',
        '            exit 1',
        '          fi',
        '          echo "version=$version" >> "$GITHUB_OUTPUT"',
      ],
      cache: ['      - name: Cache the Playwright browser', '        uses: actions/cache@v4', '        with:', `          ${CACHE_PATH_LINE}`, `          ${CACHE_KEY_LINE}`],
      install: ['      - name: Install Playwright chromium', `        ${PLAYWRIGHT_INSTALL_LINE}`],
      test: ['      - name: E2E tests', '        run: npm run test:e2e'],
    };
    const jobOf = (order: string[], edit: (text: string) => string = (text) => text): Job =>
      jobNamed(
        edit(['jobs:', '  e2e:', '    runs-on: ubuntu-latest', '    steps:', ...order.flatMap((name) => ['', ...(blocks[name] ?? [])])].join('\n')),
        'e2e',
      );
    const full = ['checkout', 'read', 'cache', 'install', 'test'];
    const edited = (from: string, to: string): string[] =>
      playwrightCacheProblems(
        jobOf(full, (text) => {
          expect(text, `the good text has ${from}`).toContain(from);
          return text.replaceAll(from, to);
        }),
      );

    it('accepts the layout of the design', () => {
      expect(playwrightCacheProblems(jobOf(full))).toEqual([]);
    });

    it('finds a missing step, and steps out of order', () => {
      expect(playwrightCacheProblems(jobOf(['checkout', 'cache', 'install', 'test']))).toContain('no step with id: playwright');
      expect(playwrightCacheProblems(jobOf(['checkout', 'read', 'install', 'test']))).toContain('no step uses actions/cache@v4');
      expect(playwrightCacheProblems(jobOf(['checkout', 'read', 'cache', 'test']))).toContain(`no step '${PLAYWRIGHT_INSTALL_LINE}'`);
      expect(playwrightCacheProblems(jobOf(['checkout', 'read', 'cache', 'install']))).toContain("no step 'run: npm run test:e2e'");
      expect(playwrightCacheProblems(jobOf(['checkout', 'cache', 'read', 'install', 'test']))).toHaveLength(1);
      expect(playwrightCacheProblems(jobOf(['checkout', 'read', 'install', 'cache', 'test']))).toHaveLength(1);
      expect(playwrightCacheProblems(jobOf(['checkout', 'read', 'cache', 'test', 'install']))).toHaveLength(1);
    });

    it('finds a version that is not the locked one, or a check that does not refuse a range', () => {
      expect(edited('package-lock.json', 'package.json')).toContain('the version step does not read the lock file version');
      expect(edited('^[0-9]+\\.[0-9]+\\.[0-9]+$', '^.*$').length).toBeGreaterThan(0);
      expect(edited('^[0-9]+\\.[0-9]+\\.[0-9]+$', '[0-9]+\\.[0-9]+\\.[0-9]+').length).toBeGreaterThan(0);
      expect(edited('if ! [[ $version =~ ^[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then', "if ! printf '%s' \"$version\" | grep -Eq '^[0-9.]+$'; then")).toContain(
        'no whole-value check of $version',
      );
      expect(edited('            exit 1\n', '')).toContain('the version check does not end in an error line and exit 1');
      expect(edited('echo "version=$version" >> "$GITHUB_OUTPUT"', 'echo done')).toContain('the version step does not set its version output');
    });

    it('finds a cache with another path, another key, a restore-keys line, another action version or no with:', () => {
      expect(edited('~/.cache/ms-playwright', '~/.cache')).toHaveLength(1);
      expect(edited('outputs.version }}', 'outputs.version }}-x')).toHaveLength(1);
      expect(edited('chromium-${{', 'firefox-${{')).toHaveLength(1);
      expect(edited(CACHE_KEY_LINE, `${CACHE_KEY_LINE}\n          restore-keys: playwright-`)).toEqual([
        expect.stringMatching(/^the cache with:/),
        'the cache sets restore-keys',
      ]);
      expect(edited('actions/cache@v4', 'actions/cache@v3')).toContain('no step uses actions/cache@v4');
      expect(edited('        with:\n', '')).toHaveLength(1);
    });

    it('finds an install that skips the OS packages, and an e2e run that is another command', () => {
      expect(edited('--with-deps ', '')).toContain(`no step '${PLAYWRIGHT_INSTALL_LINE}'`);
      expect(edited('run: npm run test:e2e', 'run: npm run gate')).toContain("no step 'run: npm run test:e2e'");
    });

    it('reads an upload artifact name, and finds a missing name or with', () => {
      const upload = (...lines: string[]): Job =>
        jobNamed(['jobs:', '  e2e:', '    runs-on: x', '    steps:', '      - uses: actions/upload-artifact@v4.6.2', ...lines].join('\n'), 'e2e');
      expect(uploadArtifactNames(upload('        with:', '          name: a-${{ matrix.attempt }}', '          path: x'))).toEqual(['name: a-${{ matrix.attempt }}']);
      expect(uploadArtifactNames(upload('        with:', '          path: x'))).toEqual(['(no name:)']);
      expect(uploadArtifactNames(upload('        name: Upload'))).toEqual(['(no with:)']);
      expect(uploadArtifactNames(jobOf(full))).toEqual([]);
    });

    it('finds a docker compose line in any spelling, and none in a job without one', () => {
      const compose = (line: string): Job => jobNamed(['jobs:', '  e2e:', '    runs-on: x', '    steps:', `      - run: ${line}`].join('\n'), 'e2e');
      for (const line of ['docker compose logs --no-color', 'docker compose down --volumes', 'docker-compose up -d']) {
        expect(dockerComposeLines(compose(line)), line).toEqual([`- run: ${line}`]);
      }
      expect(dockerComposeLines(compose('npm run test:e2e'))).toEqual([]);
      expect(dockerComposeLines(jobOf(full))).toEqual([]);
    });
  });
});

describe('the copy jobs run side by side and one red copy does not stop the others', () => {
  for (const [, copyId] of PAIRS) {
    it(`the ${copyId} strategy keeps fail-fast false and the matrix from plan, and sets no max-parallel`, () => {
      expect(strategyProblems(copyJobOf(copyId))).toEqual([]);
    });
  }
});

describe('the workflow checks are not vacuous', () => {
  const gateJob = [
    'jobs:',
    '  gate:',
    '    name: gate',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 45',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '',
    '      - name: Gate',
    '        run: npm run gate',
  ];
  const copyJob = (...steps: string[]): string[] => [
    'jobs:',
    '  copy:',
    '    name: repeat ${{ matrix.attempt }}',
    '    needs: plan',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 45',
    '    steps:',
    ...steps,
  ];
  const checkout = ['      - uses: actions/checkout@v4'];
  const refWith = ['        with:', '          ref: ${{ needs.plan.outputs.ref }}'];
  const gate = (): Job => jobNamed(gateJob.join('\n'), 'gate');
  const copyStepsOf = (...lines: string[]) => withoutCopyRef(stepsOf(jobNamed(copyJob(...lines).join('\n'), 'copy')));
  const gateStep = ['      - name: Gate', '        run: npm run gate'];

  it('reads jobs, check names, settings and steps through comments, blank lines and CRLF', () => {
    const text = ['# a comment', ...gateJob, '      # another', ''].join('\r\n');
    expect(jobsOf(text).map((job) => job.id)).toEqual(['gate']);
    expect(checkNameOf(jobNamed(text, 'gate'))).toBe('gate');
    expect(timeoutOf(jobNamed(text, 'gate'))).toBe(45);
    expect(stepsOf(jobNamed(text, 'gate'))).toHaveLength(2);
    expect(checkNameOf(jobNamed(copyJob(...gateStep).join('\n'), 'copy'))).toBe('repeat ${{ matrix.attempt }}');
    // A job with no name is shown by its id, and a quoted name loses its quotes.
    expect(checkNameOf({ id: 'build', body: [], keys: [] })).toBe('build');
    expect(checkNameOf({ id: 'x', body: [], keys: [{ key: 'name', inline: '"gate"', body: [] }] })).toBe('gate');
  });

  it('finds a step, a setting, a timeout and an extra step that differ from the gate job', () => {
    const same = copyStepsOf(...checkout, ...refWith, '', ...gateStep);
    expect(same.removed).toBe(1);
    expect(same.steps).toEqual(stepsOf(gate()));
    const changed = copyStepsOf(...checkout, ...refWith, '      - name: Gate', '        run: npm run check');
    expect(changed.steps).not.toEqual(stepsOf(gate()));
    const extra = copyStepsOf(...checkout, ...refWith, ...gateStep, '      - run: echo done');
    expect(extra.steps).not.toEqual(stepsOf(gate()));
    const guarded = copyStepsOf(...checkout, ...refWith, ...gateStep, '        if: always()');
    expect(guarded.steps).not.toEqual(stepsOf(gate()));
    const slower = jobNamed(copyJob(...gateStep).join('\n').replace('timeout-minutes: 45', 'timeout-minutes: 60'), 'copy');
    expect(timeoutOf(slower)).not.toBe(timeoutOf(gate()));
    expect(jobSettings(slower)).not.toEqual(jobSettings(gate()));
    const env = jobNamed(copyJob(...gateStep).join('\n').replace('    steps:', '    env:\n      CI: x\n    steps:'), 'copy');
    expect(jobSettings(env)).not.toEqual(jobSettings(gate()));
    // The identity keys are not settings: the copy's name, needs and strategy are not compared.
    expect(jobSettings(jobNamed(copyJob(...gateStep).join('\n'), 'copy'))).toEqual(jobSettings(gate()));
  });

  it('allows the checkout ref and nothing like it', () => {
    expect(copyStepsOf(...checkout, ...refWith).removed).toBe(1);
    expect(copyStepsOf(...checkout).removed).toBe(0);
    // Another `with:` on the checkout, or a ref from somewhere else, is a difference.
    expect(copyStepsOf(...checkout, '        with:', '          ref: main').removed).toBe(0);
    expect(copyStepsOf(...checkout, '        with:', '          fetch-depth: 0').removed).toBe(0);
    expect(copyStepsOf(...checkout, ...refWith, '          fetch-depth: 0').removed).toBe(0);
    // The ref is allowed on a checkout step only.
    expect(copyStepsOf('      - uses: actions/setup-node@v4', ...refWith).removed).toBe(0);
  });

  it('reads the trigger from every form of on:', () => {
    const on = (...lines: string[]): string[] => triggersOf([...lines, 'jobs:', '  a:', '    runs-on: x'].join('\n'));
    expect(on('on:', '  workflow_dispatch:', '    inputs:', '      runs:', '        type: number')).toEqual(['workflow_dispatch']);
    expect(on('on:', '  workflow_dispatch:', '  pull_request:')).toEqual(['workflow_dispatch', 'pull_request']);
    expect(on('on:', '  push:', '    branches: [main]', '  schedule:', '    - cron: "0 0 * * *"')).toEqual(['push', 'schedule']);
    expect(on('on:', '  - workflow_dispatch', '  - push')).toEqual(['workflow_dispatch', 'push']);
    expect(on('on:', '- push')).toEqual(['push']);
    expect(on('on: push')).toEqual(['push']);
    expect(on('on: [workflow_dispatch, pull_request]')).toEqual(['workflow_dispatch', 'pull_request']);
    expect(on('"on":', '  pull_request:')).toEqual(['pull_request']);
    expect(triggersOf(workflowText(GATE_FILE))).toEqual(['pull_request']);
  });

  it('finds every way a line lets a failure pass, and none in a plain line or an expression', () => {
    for (const line of [
      'run: npm run test:timing || true',
      'run: npm run test:timing || status=$?',
      'run: npm run test:timing || :',
      'run: npm run test:timing || exit 0',
      '  continue-on-error: true',
      '  Continue-On-Error: ${{ matrix.x }}',
      'set +e',
      'run: npm run test:timing; true',
      'run: npm run test:timing ; exit 0',
      '  exit 0',
      '  shell: bash {0}',
    ]) {
      expect(swallowingLines([line]), line).toEqual([line.trim()]);
    }
    for (const line of [
      'run: npm run gate',
      'group: gate-repeat-${{ inputs.pr || github.ref }}',
      'if: always()',
      'if: failure()',
      'run: set -e',
      '  exit 1',
      '  shell: bash',
    ]) {
      expect(swallowingLines([line]), line).toEqual([]);
    }
  });

  it('finds the timing suite in a job by any of its names, and not in the gate scripts', () => {
    for (const line of [
      'run: npm run test:timing',
      'run: npx vitest run --config vitest.timing.config.mts',
      'run: npx vitest run tests/timing',
      'run: npx vitest run x.timing.test.ts',
    ]) {
      expect(TIMING_TEXT.test(line), line).toBe(true);
    }
    expect(TIMING_TEXT.test('run: npm run gate')).toBe(false);
  });
});

describe('the ref, input, permission and strategy checks are not vacuous', () => {
  const jobWith = (...steps: string[]): Job =>
    jobNamed(['jobs:', '  copy:', '    runs-on: x', '    steps:', ...steps].join('\n'), 'copy');
  const checkout = '      - uses: actions/checkout@v4';
  const refWith = ['        with:', '          ref: ${{ needs.plan.outputs.ref }}'];
  const workflowWith = (...head: string[]): string => [...head, 'jobs:', '  a:', '    runs-on: x', '    steps:', '      - run: echo'].join('\n');

  it('finds every line that writes an output, the environment or the PATH, and not an ordinary line', () => {
    for (const line of [
      'echo "ref=main" >> "$GITHUB_OUTPUT"',
      'echo ref=main >> $GITHUB_OUTPUT',
      'echo "ref=main" >> "$GITHUB_ENV"',
      'echo "::set-output name=ref::main"',
      'echo /x >> "$GITHUB_PATH"',
    ]) {
      expect(outputWrites([`  ${line}`]), line).toEqual([line]);
    }
    expect(outputWrites(['echo "Testing the dispatched ref $GITHUB_REF at $GITHUB_SHA"', 'ref="$sha"'])).toEqual([]);
  });

  it('finds every assignment to ref, and not a use of it', () => {
    for (const line of ['ref=main', 'ref="refs/pull/$PR/head"', 'export ref=x', 'declare -x ref=1', 'readonly ref=2', 'ref+=x', "ref=''"]) {
      expect(refAssignments([`  ${line}`]), line).toEqual([line]);
    }
    for (const line of ['echo "ref=$ref" >> "$GITHUB_OUTPUT"', 'sha="$(git ls-remote x "refs/pull/$PR/merge")"', 'prefix=1', 'echo $ref']) {
      expect(refAssignments([line]), line).toEqual([]);
    }
  });

  it('finds a checkout that takes no ref, another ref, an extra option, or no checkout at all', () => {
    expect(checkoutRefProblems(jobWith(checkout, ...refWith))).toEqual([]);
    expect(checkoutRefProblems(jobWith(checkout))).toHaveLength(1);
    expect(checkoutRefProblems(jobWith(checkout, '        with:', '          ref: main'))).toHaveLength(1);
    expect(checkoutRefProblems(jobWith(checkout, '        with:', '          ref: refs/pull/1/head'))).toHaveLength(1);
    expect(checkoutRefProblems(jobWith(checkout, ...refWith, '          fetch-depth: 0'))).toHaveLength(1);
    expect(checkoutRefProblems(jobWith('      - uses: actions/setup-node@v4'))).toEqual(['copy: no checkout']);
    // One good checkout does not excuse a second that takes no ref.
    expect(checkoutRefProblems(jobWith(checkout, ...refWith, checkout))).toHaveLength(1);
  });

  it('reads a whole-value check, and finds none in a grep, an unanchored or a half-anchored test', () => {
    const check = (line: string): RegExp | null => wholeValueCheck([`  ${line}`], 'RUNS');
    const good = check('if ! [[ $RUNS =~ ^([1-9]|10)$ ]]; then');
    expect(good?.test('10')).toBe(true);
    expect(good?.test('5\nabc')).toBe(false);
    expect(check("if ! printf '%s' \"$RUNS\" | grep -Eq '^([1-9]|10)$'; then")).toBeNull();
    expect(check('if ! [[ $RUNS =~ ([1-9]|10) ]]; then')).toBeNull();
    expect(check('if ! [[ $RUNS =~ ^([1-9]|10) ]]; then')).toBeNull();
    expect(check('if ! [[ $RUNS =~ ([1-9]|10)$ ]]; then')).toBeNull();
    expect(check('if [[ $RUNS =~ ^([1-9]|10)$ ]]; then')).toBeNull();
    expect(wholeValueCheck(['if ! [[ $RUNS =~ ^([1-9]|10)$ ]]; then'], 'PR')).toBeNull();
    // A pattern that is whole-value but too wide is read, and the real test's cases refuse it.
    expect(check('if ! [[ $RUNS =~ ^[0-9]+$ ]]; then')?.test('11')).toBe(true);
    // The per-line match the old check made passes a value the whole-value one refuses.
    expect(/^([1-9]|10)$/m.test('5\nabc')).toBe(true);
    expect(/^([1-9]|10)$/.test('5\nabc')).toBe(false);
  });

  it('finds an input handed to grep, and not a grep of something else', () => {
    for (const line of ['printf \'%s\' "$RUNS" | grep -Eq x', 'echo "$PR" | grep -q 4', 'grep -q x <<< "${PR}"']) {
      expect(inputGrepLines([line]), line).toEqual([line]);
    }
    expect(inputGrepLines(['printf \'%s\' "$sha" | grep -Eq x', 'echo "$PRIOR" | grep x', 'echo "$RUNS"'])).toEqual([]);
  });

  it('finds permissions that are missing, wider, inline or set on a job, and a secret in any form', () => {
    expect(permissionProblems(workflowWith('permissions:', '  contents: read'))).toEqual([]);
    expect(permissionProblems(workflowWith())).toHaveLength(1);
    expect(permissionProblems(workflowWith('permissions:', '  contents: write'))).toHaveLength(1);
    expect(permissionProblems(workflowWith('permissions:', '  contents: read', '  pull-requests: write'))).toHaveLength(1);
    expect(permissionProblems(workflowWith('permissions: write-all'))).toHaveLength(1);
    expect(permissionProblems(workflowWith('permissions: read-all'))).toHaveLength(1);
    expect(permissionProblems(workflowWith('permissions: {}'))).toHaveLength(1);
    expect(permissionProblems(workflowWith('permissions:', '  contents: read', 'permissions:', '  contents: read'))).toHaveLength(1);
    const jobLevel = workflowWith('permissions:', '  contents: read').replace('    runs-on: x', '    runs-on: x\n    permissions:\n      contents: read');
    expect(permissionProblems(jobLevel)).toEqual(['job a sets permissions']);
    for (const line of ['  X: ${{ secrets.TOKEN }}', "  X: ${{ secrets['TOKEN'] }}", '    secrets: inherit', '  X: ${{ toJSON(secrets) }}']) {
      expect(secretLines(`# secrets.A\n${line}\n`), line).toEqual([line]);
    }
    expect(secretLines('# secrets.A\nrun: echo "random secretsx"\nrun: npm run env:init\n')).toEqual([]);
  });

  it('finds a strategy that stops the other copies, runs them one at a time, or takes a matrix not from plan', () => {
    const copy = (...strategy: string[]): Job =>
      jobNamed(['jobs:', '  copy:', '    runs-on: x', '    strategy:', ...strategy, '    steps:', '      - run: echo'].join('\n'), 'copy');
    const matrix = ['      matrix:', '        attempt: ${{ fromJSON(needs.plan.outputs.attempts) }}'];
    expect(strategyProblems(copy('      fail-fast: false', ...matrix))).toEqual([]);
    expect(strategyProblems(copy('      fail-fast: true', ...matrix))).toEqual(['missing fail-fast: false']);
    expect(strategyProblems(copy(...matrix))).toEqual(['missing fail-fast: false']);
    expect(strategyProblems(copy('      fail-fast: false', '      matrix:', '        attempt: [1]'))).toHaveLength(1);
    expect(strategyProblems(copy('      fail-fast: false', '      max-parallel: 1', ...matrix))).toEqual(['sets max-parallel: 1']);
    expect(strategyProblems(jobWith('      - run: echo'))).toEqual(['no strategy']);
  });
});

// The e2e run's projects (#363, replacing the #361 container pin of run 2026-11-23-361-repeat-9-red). No
// spec starts, stops or removes a container while the browser tests run: the stack is up before the first
// test (tests/e2e/global-setup.ts), so no network interface changes under a page load (#361) and no spec
// needs a project of its own for it. `playwright.config.ts` has two projects: `chromium` (parallel, specs
// that only read) and `serial` (one worker, after `chromium`, the specs that write a database), and lists
// the serial specs in SERIAL_SPECS; this pin keeps the list and the specs in step. The config is read as
// text: it cannot import from tests/, and nothing here imports it.

const CONFIG_FILE = 'playwright.config.ts';
const SERIAL_DEFINITION =
  "const SERIAL = new RegExp(`(^|[\\\\\\\\/])(${SERIAL_SPECS.join('|')})\\\\.spec\\\\.ts$`);";
/**
 * A spec that writes the main e2e database (#339): a bare `psql(` call (not the `.psql(` method of a variant app,
 * which writes that variant's own database), the create-admin or enrol-admin command, or a `verb(` whose first argument is not the
 * literal `'app-no-db'`, `'app-flag-off'` or `'app-flag-on'` (a verb in the main `app` service reaches its database).
 */
const DATABASE_WRITER = /(?<![.\w])psql\(|\b(?:createAdmin|enrol)WithCommand\(|\bverb\((?!\s*'(?:app-no-db|app-flag-off|app-flag-on)')/;

/** The stems in the `SERIAL_SPECS` array literal of the config text, or null when the literal is missing or holds anything but single-quoted stems. */
function serialSpecsOf(config: string): string[] | null {
  const literal = /const SERIAL_SPECS = \[([^\]]*)\];/.exec(config);
  if (!literal) return null;
  const body = literal[1] ?? '';
  const stems = [...body.matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1] ?? '');
  const rest = body.replace(/'[a-z0-9-]+'/g, '').replace(/[\s,]/g, '');
  return rest === '' ? stems : null;
}

/** The text of the project object that starts `{ name: '<name>'`, braces included, or null. */
function projectBlock(config: string, name: string): string | null {
  const at = config.indexOf(`name: '${name}'`);
  if (at < 0) return null;
  const open = config.lastIndexOf('{', at);
  if (open < 0 || config.slice(open + 1, at).trim() !== '') return null;
  let depth = 0;
  for (let index = open; index < config.length; index += 1) {
    if (config[index] === '{') depth += 1;
    if (config[index] === '}') {
      depth -= 1;
      if (depth === 0) return config.slice(open, index + 1);
    }
  }
  return null;
}

/** The names of the projects of the config text, in order (`name: '<name>'`). */
const projectNames = (config: string): string[] => [...config.matchAll(/\bname: '([^']*)'/g)].map((match) => match[1] ?? '');

const e2eSpecs = (): Record<string, string> =>
  Object.fromEntries(
    tsFilesUnder('tests/e2e')
      .filter((file) => file.endsWith('.spec.ts'))
      .map((file) => [file, read(file)]),
  );

/** What is wrong between the listed serial stems and the specs: a duplicate, a stem with no spec, a spec that writes a database and is not listed. */
function serialListProblems(listed: string[], specs: Record<string, string>): string[] {
  const stems = Object.keys(specs).map((file) => path.basename(file).replace(/\.spec\.ts$/, ''));
  const writers = Object.entries(specs)
    .filter(([, source]) => DATABASE_WRITER.test(source))
    .map(([file]) => path.basename(file).replace(/\.spec\.ts$/, ''))
    .sort();
  return [
    ...listed.filter((stem, index) => listed.indexOf(stem) !== index).map((stem) => `${stem}: listed twice`),
    ...listed.filter((stem) => !stems.includes(stem)).map((stem) => `${stem}: listed, but no such spec`),
    ...writers.filter((stem) => !listed.includes(stem)).map((stem) => `${stem}: writes a database, not in SERIAL_SPECS`),
  ];
}

// The e2e run owns its stack (#363, run 2026-11-24-363-e2e-own-stack, 03-design § Scripts and pins, items a to c).
// `playwright test` builds, starts and removes its own Compose project (global setup and teardown), named by the
// development project's name followed by `-e2e` (`los-tres-e2e` when `.env` does not name the development project;
// run 2026-12-02-e2e-project-name, 02-design § The pin after the change);
// the project identity is written once, by playwright.config.ts, and every docker call a spec or helper makes
// inherits it, through tests/support/e2e-stack.ts. The config is read as text, as the pin above does.
// Items a to c: the stack identity and the one docker caller. Items d to h: no spec or helper builds, starts or
// stops a container, the serial list, the two project blocks, and the one call of the create-admin command.

const GLOBAL_SETUP_LINE = "globalSetup: './tests/e2e/global-setup.ts'";
const GLOBAL_TEARDOWN_LINE = "globalTeardown: './tests/e2e/global-teardown.ts'";
const E2E_OVERRIDE_FILE = 'tests/e2e/compose.e2e.yaml';
const E2E_STACK_FILE = 'tests/support/e2e-stack.ts';
/**
 * The development project's name: lowercase letters and digits joined by single `-` or `_`. Stricter than Compose's
 * own rule on purpose (Compose accepts `ab_`, which would make the image `ab_-e2e-app`, no valid reference). The
 * config tests the same pattern, and the default in the config is held to it here.
 */
const DEVELOPMENT_NAME = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
/** The one failure message of the naming rule: one line, `e2e config:` prefix, and never the value (a malformed `.env` line can swallow a secret). */
const E2E_PROJECT_MESSAGE = 'e2e config: COMPOSE_PROJECT_NAME in .env must be lowercase letters and digits joined by single - or _, and must not end in -e2e';
const PROJECT_DEFAULT_DECLARATION = /const DEFAULT_DEVELOPMENT_PROJECT = '([^']*)';/g;
// The lines of the naming rule in the config, compared after trimming each line. The read line is the whole
// expression, so the `.env` guard, the `.trim()` and the blank-means-default `||` are pinned with it.
const PROJECT_DECLARATION_LINE = 'const developmentProject =';
const PROJECT_READ_LINE =
  "(existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')).COMPOSE_PROJECT_NAME?.trim() : undefined) || DEFAULT_DEVELOPMENT_PROJECT;";
const PROJECT_CHECK_LINE = `if (!/${DEVELOPMENT_NAME.source}/.test(developmentProject) || developmentProject.endsWith('-e2e')) {`;
const PROJECT_THROW_LINE = `throw new Error('${E2E_PROJECT_MESSAGE}');`;
const PROJECT_NAME_LINE = 'process.env.COMPOSE_PROJECT_NAME = `${developmentProject}-e2e`;';
/** What every `image:` line of the override must be: Compose supplies the variable from the project, so it is always defined. */
const PROJECT_IMAGE = '${COMPOSE_PROJECT_NAME}-app';

/** The config's lines, each trimmed, CRLF or LF. */
const trimmedLines = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trim());
/** How many times `needle` occurs in `text`. */
const occurrences = (text: string, needle: string): number => text.split(needle).length - 1;

/**
 * What is wrong with the way the config, `compose.yaml` and the override name the e2e project. The rule: the
 * development project's name (the `.env` file's entry, else the default) followed by `-e2e`.
 * 1. one assignment, in the derived form;
 * 2. the default is a valid name, not ending in `-e2e`, and equal to the `name:` of compose.yaml;
 * 3. the entry is read from the `.env` file text once and no other line of code names the variable, so a worker
 *    that already holds the e2e name cannot derive it again;
 * 4. the validation (pattern and `-e2e` ending) and its one message line exist, never echo the value and come
 *    before the assignment;
 * 5. the file list names both files;
 * 6. every image of the override follows the project.
 */
function projectProblems(config: string, composeYaml: string, override: string): string[] {
  const problems: string[] = [];
  const lines = trimmedLines(config);
  const lineCount = (wanted: string): number => lines.filter((line) => line === wanted).length;

  // 1. One assignment site, in the derived form.
  const anyAssignment = [...config.matchAll(/COMPOSE_PROJECT_NAME\s*=(?!=)/g)].length;
  const derived = lineCount(PROJECT_NAME_LINE);
  if (anyAssignment !== 1 || derived !== 1) {
    problems.push(`COMPOSE_PROJECT_NAME is assigned ${anyAssignment} times, ${derived} in the derived form; expected once, as \`\${developmentProject}-e2e\``);
  }

  // 2. The default is the development default.
  const defaults = [...config.matchAll(PROJECT_DEFAULT_DECLARATION)].map((match) => match[1] ?? '');
  const development = /^name: (\S+)$/m.exec(composeYaml)?.[1] ?? '';
  if (development === '') problems.push('compose.yaml has no top-level name');
  if (defaults.length !== 1) {
    problems.push(`DEFAULT_DEVELOPMENT_PROJECT is declared ${defaults.length} times; expected once`);
  } else {
    const fallback = defaults[0] ?? '';
    if (!DEVELOPMENT_NAME.test(fallback)) problems.push(`the default project name '${fallback}' is not lowercase letters and digits joined by single - or _`);
    if (fallback.endsWith('-e2e')) problems.push(`the default project name '${fallback}' ends in -e2e`);
    if (development !== '' && fallback !== development) problems.push(`the default project name '${fallback}' is not the development default, the name: of compose.yaml ('${development}')`);
  }

  // 3. No stray read: one `.env` text read, and no other code line names the variable.
  const declaration = lines.indexOf(PROJECT_DECLARATION_LINE);
  if (lineCount(PROJECT_DECLARATION_LINE) !== 1 || lineCount(PROJECT_READ_LINE) !== 1 || lines[declaration + 1] !== PROJECT_READ_LINE) {
    problems.push('the development project is not read once, as the parseEnv read of the .env file text, with the default for a blank entry');
  }
  const codeNames = lines.filter((line) => !line.startsWith('//')).reduce((sum, line) => sum + occurrences(line, 'COMPOSE_PROJECT_NAME'), 0);
  // The three are the read line, the message line and the assignment.
  if (codeNames !== 3) problems.push(`code names COMPOSE_PROJECT_NAME ${codeNames} times; expected 3: the .env read, the message and the assignment`);

  // 4. The validation, its message, and their place before the assignment.
  if (lineCount(PROJECT_CHECK_LINE) !== 1) problems.push('the validation (pattern and -e2e ending) is missing or changed');
  if (lineCount(PROJECT_THROW_LINE) !== 1) problems.push('the failure message line is missing, changed, or repeats a value');
  if (lines.indexOf(PROJECT_CHECK_LINE) < 0 || lines.indexOf(PROJECT_CHECK_LINE) > lines.indexOf(PROJECT_NAME_LINE)) {
    problems.push('the validation does not come before the assignment');
  }

  // 5. The file list.
  const fileAssignment = /process\.env\.COMPOSE_FILE = (.*);/.exec(config)?.[1] ?? '';
  for (const file of ["'compose.yaml'", `'${E2E_OVERRIDE_FILE}'`]) {
    if (!fileAssignment.includes(file)) problems.push(`COMPOSE_FILE does not name ${file}`);
  }

  // 6. Every image follows the project.
  const images = [...override.matchAll(/^\s+image: (\S+)\s*$/gm)].map((match) => match[1] ?? '');
  if (images.length === 0) problems.push('the override sets no image');
  for (const image of images) {
    if (image !== PROJECT_IMAGE) problems.push(`override image '${image}' is not '${PROJECT_IMAGE}'`);
  }
  return problems;
}

/** A source that assigns `COMPOSE_PROJECT_NAME` or `COMPOSE_FILE`, by `=` or as an object key (`env: { COMPOSE_FILE: ... }`). */
const COMPOSE_IDENTITY_WRITE = /COMPOSE_(?:PROJECT_NAME|FILE)['"\]]*\s*[:=](?!=)/;
/** A source that passes the project or the file list on a docker command line instead of inheriting them. */
const COMPOSE_IDENTITY_FLAG = /['"](?:-p|--project-name|-f|--file)['"]/;
/** A source that starts a docker process itself. */
const DOCKER_PROCESS = /\b(?:spawn|exec|execFile)(?:Sync)?\(\s*['"]docker\b/;
/**
 * A source that builds, starts, stops or removes a container or a network: a lifecycle verb of `docker` or
 * `docker compose` as a quoted argument of an argument list, or `--network`. `exec` is not
 * one: it runs a process inside a container that is already up.
 */
const LIFECYCLE =
  /[[,]\s*['"](?:run|rm|create|start|stop|kill|restart|up|down|build|pause|unpause)['"]\s*[,\]]|--network/;

/** The paths of `files` (path to text) whose text matches `pattern`, sorted. */
const filesMatching = (files: Record<string, string>, pattern: RegExp): string[] =>
  Object.entries(files)
    .filter(([, text]) => pattern.test(text))
    .map(([file]) => file)
    .sort();

/** Every ts file of tests/e2e and tests/support, path to text, with no exemption. */
const e2eAndSupportFiles = (): Record<string, string> =>
  Object.fromEntries([...tsFilesUnder('tests/e2e'), ...tsFilesUnder('tests/support')].map((file) => [file, read(file)]));

describe('the e2e run owns its stack: one project, set in the config (#363)', () => {
  const config = read(CONFIG_FILE);

  it('(a) the config names one global setup and one global teardown, and both files exist', () => {
    expect(config.split(GLOBAL_SETUP_LINE).length - 1).toBe(1);
    expect(config.split(GLOBAL_TEARDOWN_LINE).length - 1).toBe(1);
    expect(existsSync(path.resolve(process.cwd(), 'tests/e2e/global-setup.ts'))).toBe(true);
    expect(existsSync(path.resolve(process.cwd(), 'tests/e2e/global-teardown.ts'))).toBe(true);
  });

  it('(b) the project is the development name followed by -e2e, derived and assigned once, and the files and the image follow it', () => {
    expect(projectProblems(config, read('compose.yaml'), read(E2E_OVERRIDE_FILE))).toEqual([]);
  });

  it('(b) the stack helper refuses a project that does not end in -e2e, and accepts one that does', () => {
    const was = process.env.COMPOSE_PROJECT_NAME;
    try {
      for (const refused of ['', '   ', 'los-tres', 'lostres-b', 'e2e', 'los-tres-e2e-x']) {
        vi.stubEnv('COMPOSE_PROJECT_NAME', refused);
        expect(() => e2eProject(), JSON.stringify(refused)).toThrow(/^e2e: run through playwright test/);
      }
      vi.stubEnv('COMPOSE_PROJECT_NAME', undefined);
      expect(() => e2eProject()).toThrow(/^e2e: run through playwright test/);
      for (const accepted of ['los-tres-e2e', 'lostres-b-e2e', ' lostres-b-e2e ']) {
        vi.stubEnv('COMPOSE_PROJECT_NAME', accepted);
        expect(e2eProject(), accepted).toBe(accepted.trim());
      }
    } finally {
      vi.unstubAllEnvs();
    }
    // The helper leaves the environment as it found it.
    expect(process.env.COMPOSE_PROJECT_NAME).toBe(was);
  });

  it('(c) no spec or helper assigns the project, names the old base URL or passes a project flag; only e2e-stack.ts reads the project and starts docker', () => {
    const files = e2eAndSupportFiles();
    // The scan sees the trees, or an empty directory would pass.
    expect(Object.keys(files).length).toBeGreaterThan(30);
    expect(files[E2E_STACK_FILE]).toBeDefined();

    expect(filesMatching(files, COMPOSE_IDENTITY_WRITE)).toEqual([]);
    expect(filesMatching(files, /E2E_BASE_URL/)).toEqual([]);
    expect(filesMatching(files, COMPOSE_IDENTITY_FLAG)).toEqual([]);
    expect(filesMatching(files, /COMPOSE_PROJECT_NAME/)).toEqual([E2E_STACK_FILE]);
    expect(filesMatching(files, DOCKER_PROCESS)).toEqual([E2E_STACK_FILE]);
  });

  it('(d) only the global setup and the global teardown build, start, stop or remove a container', () => {
    const files = e2eAndSupportFiles();
    expect(Object.keys(files).length).toBeGreaterThan(30);
    // The lifecycle is the two files that own it; a spec, a helper or e2e-stack.ts that matches fails by name.
    expect(filesMatching(files, LIFECYCLE)).toEqual(['tests/e2e/global-setup.ts', 'tests/e2e/global-teardown.ts']);
  });

  it('(e) SERIAL_SPECS is a literal list of existing specs, with no duplicate, and holds every spec that writes a database', () => {
    const listed = serialSpecsOf(read(CONFIG_FILE));
    expect(listed, 'the literal is missing or not made of plain stems').not.toBeNull();
    expect((listed ?? []).length).toBeGreaterThanOrEqual(5);
    const specs = e2eSpecs();
    // The scan sees the specs, or an empty directory would pass.
    expect(Object.keys(specs).length).toBeGreaterThan(20);
    expect(serialListProblems(listed ?? [], specs)).toEqual([]);
  });

  it('(f) the config has the two projects, chromium in parallel and serial after it on one worker, and none of the old ones', () => {
    expect(config).toContain(SERIAL_DEFINITION);
    expect(projectNames(config)).toEqual(['chromium', 'serial']);

    const chromium = projectBlock(config, 'chromium') ?? '';
    expect(chromium).toMatch(/testIgnore: SERIAL\b/);
    expect(chromium).not.toMatch(/\bdependencies\b|\bworkers\b/);

    const serial = projectBlock(config, 'serial') ?? '';
    expect(serial).toMatch(/testMatch: SERIAL\b/);
    expect(serial).toMatch(/dependencies: \['chromium'\]/);
    expect(serial).toMatch(/\bworkers: 1\b/);

    // No global worker count: the one `workers` above is the only one.
    expect([...config.matchAll(/\bworkers\s*:/g)]).toHaveLength(1);
    for (const gone of ['CONTAINER_SPECS', 'CONTAINERS', 'CATALOGUE_FLOW', "'containers'", "'catalogue-file'", '--network']) {
      expect(config, gone).not.toContain(gone);
    }
  });

  it('(g) the create-admin command has one call site: its own test in admin.spec.ts', () => {
    const calls = Object.entries(e2eSpecs())
      .map(([file, text]) => [file, [...text.matchAll(/\bcreateAdminWithCommand\(/g)].length] as const)
      .filter(([, count]) => count > 0);
    expect(calls).toEqual([['tests/e2e/admin.spec.ts', 1]]);
  });

  it('the checks above can fail', () => {
    const composeYaml = 'name: los-tres\n\nservices:\n';
    const override = `services:\n  app:\n    image: ${PROJECT_IMAGE}\n  app-no-db:\n    image: ${PROJECT_IMAGE}\n`;
    const fileLine = "process.env.COMPOSE_FILE = [path.resolve('compose.yaml'), path.resolve('tests/e2e/compose.e2e.yaml')].join(path.delimiter);";
    const goodLines = [
      "const DEFAULT_DEVELOPMENT_PROJECT = 'los-tres';",
      PROJECT_DECLARATION_LINE,
      `  ${PROJECT_READ_LINE}`,
      PROJECT_CHECK_LINE,
      `  ${PROJECT_THROW_LINE}`,
      '}',
      PROJECT_NAME_LINE,
      fileLine,
    ];
    const joined = (lines: string[]): string => lines.join('\n') + '\n';
    const good = joined(goodLines);
    /** The good config with one line replaced (or removed, when `to` is null). */
    const without = (from: string, to: string | null): string => {
      const at = goodLines.findIndex((line) => line.trim() === from);
      expect(at, from).toBeGreaterThanOrEqual(0);
      return joined(to === null ? goodLines.filter((_, index) => index !== at) : goodLines.map((line, index) => (index === at ? to : line)));
    };
    const withDefault = (name: string): string => without("const DEFAULT_DEVELOPMENT_PROJECT = 'los-tres';", `const DEFAULT_DEVELOPMENT_PROJECT = '${name}';`);
    const problemsOf = (config: string, yaml = composeYaml, over = override): string => projectProblems(config, yaml, over).join('\n');
    expect(projectProblems(good, composeYaml, override)).toEqual([]);
    // CRLF text reads the same as LF.
    expect(projectProblems(good.replaceAll('\n', '\r\n'), composeYaml, override)).toEqual([]);

    // 1. The assignment twice, as the old literal, in no derived form, or not at all.
    expect(problemsOf(good + "process.env.COMPOSE_PROJECT_NAME = 'other';\n")).toMatch(/assigned 2 times, 1 in the derived form; expected once/);
    expect(problemsOf(without(PROJECT_NAME_LINE, "process.env.COMPOSE_PROJECT_NAME = 'los-tres-e2e';"))).toMatch(/assigned 1 times, 0 in the derived form; expected once/);
    expect(problemsOf(without(PROJECT_NAME_LINE, 'process.env.COMPOSE_PROJECT_NAME = developmentProject;'))).toMatch(/0 in the derived form/);
    expect(problemsOf(without(PROJECT_NAME_LINE, null))).toMatch(/assigned 0 times, 0 in the derived form/);

    // 2. The default: not the development default, not a valid name, ending in -e2e, declared twice, no name in compose.yaml.
    expect(projectProblems(withDefault('other'), composeYaml, override)).toEqual([
      "the default project name 'other' is not the development default, the name: of compose.yaml ('los-tres')",
    ]);
    expect(problemsOf(withDefault('Los Tres'))).toMatch(/'Los Tres' is not lowercase letters and digits joined by single - or _/);
    expect(problemsOf(withDefault('ab_'))).toMatch(/'ab_' is not lowercase letters/);
    expect(problemsOf(withDefault('x-e2e'), 'name: x-e2e\n')).toMatch(/'x-e2e' ends in -e2e/);
    expect(problemsOf(good + "const DEFAULT_DEVELOPMENT_PROJECT = 'los-tres';\n")).toMatch(/declared 2 times; expected once/);
    expect(problemsOf(without("const DEFAULT_DEVELOPMENT_PROJECT = 'los-tres';", null))).toMatch(/declared 0 times; expected once/);
    expect(projectProblems(good, 'services:\n', override)).toEqual(['compose.yaml has no top-level name']);

    // 3. A stray read of the process environment, the `.env` text read removed or changed, no default for a blank entry,
    //    the read moved off its declaration, and a second code line naming the variable.
    expect(problemsOf(good + 'const shell = process.env.COMPOSE_PROJECT_NAME?.trim();\n')).toMatch(/code names COMPOSE_PROJECT_NAME 4 times; expected 3/);
    expect(problemsOf(good + "const { COMPOSE_PROJECT_NAME: shell } = process.env;\n")).toMatch(/code names COMPOSE_PROJECT_NAME 4 times/);
    expect(problemsOf(without(PROJECT_READ_LINE, PROJECT_READ_LINE.replace("parseEnv(readFileSync('.env', 'utf8')).COMPOSE_PROJECT_NAME", 'process.env.COMPOSE_PROJECT_NAME')))).toMatch(
      /not read once, as the parseEnv read of the \.env file text/,
    );
    expect(problemsOf(without(PROJECT_READ_LINE, PROJECT_READ_LINE.replace(' || DEFAULT_DEVELOPMENT_PROJECT', '')))).toMatch(/not read once/);
    expect(problemsOf(without(PROJECT_READ_LINE, PROJECT_READ_LINE.replace('?.trim()', '')))).toMatch(/not read once/);
    expect(problemsOf(without(PROJECT_READ_LINE, null))).toMatch(/not read once/);
    // A comment that names the variable is not a read.
    expect(projectProblems(good + '// COMPOSE_PROJECT_NAME is derived above\n', composeYaml, override)).toEqual([]);

    // 4. The pattern or the ending dropped, the message changed or echoing a value, the validation after the assignment.
    expect(problemsOf(without(PROJECT_CHECK_LINE, PROJECT_CHECK_LINE.replace(" || developmentProject.endsWith('-e2e')", '')))).toMatch(/validation \(pattern and -e2e ending\) is missing/);
    expect(problemsOf(without(PROJECT_CHECK_LINE, PROJECT_CHECK_LINE.replace(`!/${DEVELOPMENT_NAME.source}/.test(developmentProject) || `, '')))).toMatch(
      /validation \(pattern and -e2e ending\) is missing/,
    );
    expect(problemsOf(without(PROJECT_CHECK_LINE, null))).toMatch(/validation \(pattern and -e2e ending\) is missing/);
    expect(problemsOf(without(PROJECT_THROW_LINE, PROJECT_THROW_LINE.replace('must not end in -e2e', 'must be valid')))).toMatch(/failure message line is missing, changed/);
    expect(problemsOf(without(PROJECT_THROW_LINE, 'throw new Error(`e2e config: COMPOSE_PROJECT_NAME ${developmentProject} is refused`);'))).toMatch(/failure message line is missing, changed, or repeats a value/);
    expect(problemsOf(without(PROJECT_THROW_LINE, null))).toMatch(/failure message line is missing/);
    const reordered = goodLines.slice();
    const [assignment] = reordered.splice(6, 1);
    reordered.splice(3, 0, assignment ?? '');
    expect(problemsOf(joined(reordered))).toMatch(/validation does not come before the assignment/);

    // 5. A file list that drops either file.
    expect(projectProblems(good.replace("path.resolve('compose.yaml'), ", ''), composeYaml, override)).toEqual(["COMPOSE_FILE does not name 'compose.yaml'"]);
    expect(projectProblems(good.replace('tests/e2e/compose.e2e.yaml', 'x.yaml'), composeYaml, override)).toEqual([`COMPOSE_FILE does not name '${E2E_OVERRIDE_FILE}'`]);

    // 6. An image that is the old literal, the development tag, or any other name, and an override with no image.
    expect(projectProblems(good, composeYaml, override.replace(PROJECT_IMAGE, 'los-tres-e2e-app'))).toEqual([`override image 'los-tres-e2e-app' is not '${PROJECT_IMAGE}'`]);
    expect(projectProblems(good, composeYaml, override.replace(PROJECT_IMAGE, 'los-tres-app'))).toEqual([`override image 'los-tres-app' is not '${PROJECT_IMAGE}'`]);
    expect(projectProblems(good, composeYaml, 'services:\n')).toEqual(['the override sets no image']);

    // The development name pattern: accepts what Compose accepts and a real image reference needs, refuses a trailing or doubled separator.
    for (const name of ['los-tres', 'lostres-b', 'a', 'a_b1', 'x-y-z']) expect(DEVELOPMENT_NAME.test(name), name).toBe(true);
    for (const name of ['', 'ab_', '_ab', '-ab', 'a--b', 'a__b', 'a-_b', 'Los Tres', 'los tres', 'a.b']) expect(DEVELOPMENT_NAME.test(name), name).toBe(false);

    for (const source of [
      "process.env.COMPOSE_PROJECT_NAME = 'x';",
      "process.env.COMPOSE_FILE='a';",
      "spawnSync('docker', args, { env: { COMPOSE_PROJECT_NAME: 'x' } })",
      "env['COMPOSE_FILE'] = 'a';",
    ]) {
      expect(COMPOSE_IDENTITY_WRITE.test(source), source).toBe(true);
    }
    for (const source of ["const project = process.env.COMPOSE_PROJECT_NAME?.trim();", "if (process.env.COMPOSE_FILE === undefined) {}"]) {
      expect(COMPOSE_IDENTITY_WRITE.test(source), source).toBe(false);
    }

    for (const source of ["['compose', '-p', 'x', 'up']", "['compose', '--project-name', 'x']", "['compose', '-f', 'a.yaml']", '["--file", "a.yaml"]']) {
      expect(COMPOSE_IDENTITY_FLAG.test(source), source).toBe(true);
    }
    for (const source of ["['compose', 'exec', '-T', 'db']", "docker(['rm', '-f-x'])", "const path = '/p/f';"]) {
      expect(COMPOSE_IDENTITY_FLAG.test(source), source).toBe(false);
    }

    for (const source of ["spawnSync('docker', args)", 'spawn("docker", args)', "spawnSync(\n    'docker',\n    args,\n  )"]) {
      expect(DOCKER_PROCESS.test(source), source).toBe(true);
    }
    for (const source of ["spawnSync('node', ['docker'])", "const docker = 'docker';", "compose(['exec', '-T', 'db'])"]) {
      expect(DOCKER_PROCESS.test(source), source).toBe(false);
    }

    expect(filesMatching({ 'b.ts': 'x y', 'a.ts': 'x', 'c.ts': 'z' }, /x/)).toEqual(['a.ts', 'b.ts']);
    expect(filesMatching({}, /x/)).toEqual([]);
  });

  it('the checks of (d) to (g) can fail', () => {
    // (d) a lifecycle verb as a quoted argument of an argument list, either quote, any spacing, or a network flag.
    for (const verbName of ['run', 'rm', 'create', 'start', 'stop', 'kill', 'restart', 'up', 'down', 'build', 'pause', 'unpause']) {
      expect(LIFECYCLE.test(`spawnSync('docker', ['compose', '${verbName}', 'app'])`), verbName).toBe(true);
      expect(LIFECYCLE.test(`compose(["${verbName}"])`), verbName).toBe(true);
      expect(LIFECYCLE.test(`compose([ '${verbName}' , '-d'])`), verbName).toBe(true);
    }
    for (const source of ["['--network', 'host']", "'run', '-d', '--network host'"]) {
      expect(LIFECYCLE.test(source), source).toBe(true);
    }
    for (const source of [
      "compose(['exec', '-T', 'db', 'sh'])",
      "compose(['logs', '--no-color', 'app'])",
      "expect(await response.json()).toEqual({ status: 'ok', db: 'up' })",
      "await page.goto('/run/x')",
      "phase('build', () => {})",
      "const word = 'start';",
      "getByRole('button', { name: 'stop' })",
    ]) {
      expect(LIFECYCLE.test(source), source).toBe(false);
    }
    // The process detector sees an exec of a docker command line too, and still not a call inside a container.
    for (const source of ["execSync('docker compose run app')", "execFileSync('docker', args)", "spawn('docker', args)"]) {
      expect(DOCKER_PROCESS.test(source), source).toBe(true);
    }
    expect(DOCKER_PROCESS.test("execIn('app', ['sh'])")).toBe(false);

    // (e) the serial list: a literal of plain stems, and the three ways it can be out of step with the specs.
    expect(serialSpecsOf("const SERIAL_SPECS = [\n  'a', 'b-c',\n  'd1',\n];")).toEqual(['a', 'b-c', 'd1']);
    expect(serialSpecsOf('const OTHER = [];')).toBeNull();
    expect(serialSpecsOf("const SERIAL_SPECS = ['a', ...MORE];")).toBeNull();
    expect(serialSpecsOf("const SERIAL_SPECS = ['a', /* b */ 'c'];")).toBeNull();
    expect(serialSpecsOf("const SERIAL_SPECS = ['A'];")).toBeNull();
    for (const source of ['psql("select 1")', "verb('app', ['seed'])", 'verb(service, [])', 'createAdminWithCommand(a, b, c);', 'enrolWithCommand(a);']) {
      expect(DATABASE_WRITER.test(source), source).toBe(true);
    }
    for (const source of [
      "psqlScalar('select 1')",
      "execIn('db', ['sh'])",
      'const verbose = 1;',
      'serviceLogs(`app`)',
      'app.psql(`x`)',
      "verb('app-no-db', ['bogus'])",
      "verb( 'app-flag-off', [])",
      "verb('app-flag-on', [])",
    ]) {
      expect(DATABASE_WRITER.test(source), source).toBe(false);
    }
    const specs = { 'tests/e2e/a.spec.ts': 'psql("x")', 'tests/e2e/b.spec.ts': "verb('app', [])", 'tests/e2e/c.spec.ts': 'const x = 1;' };
    expect(serialListProblems(['a', 'b'], specs)).toEqual([]);
    expect(serialListProblems(['a'], specs)).toEqual(['b: writes a database, not in SERIAL_SPECS']);
    expect(serialListProblems(['a', 'b', 'z'], specs)).toEqual(['z: listed, but no such spec']);
    expect(serialListProblems(['a', 'a', 'b'], specs)).toEqual(['a: listed twice']);
    expect(serialListProblems(['c', 'a', 'b'], specs)).toEqual([]);

    // (f) the project parsers: names in order, and a block that reads only its own text.
    expect(projectNames("projects: [{ name: 'chromium' }, {\n name: 'serial',\n workers: 1 }]")).toEqual(['chromium', 'serial']);
    expect(projectNames("projects: [{ name: 'chromium' }, { name: 'containers' }, { name: 'serial' }]")).toEqual(['chromium', 'containers', 'serial']);
    expect(projectNames('const x = { id: 1 };')).toEqual([]);
    const sample = "projects: [\n  {\n    name: 'one',\n    use: { x: 1 },\n  },\n  {\n    name: 'two',\n    workers: 1,\n  },\n]";
    expect(projectBlock(sample, 'one')).toBe("{\n    name: 'one',\n    use: { x: 1 },\n  }");
    expect(projectBlock(sample, 'two')).toContain('workers: 1');
    expect(projectBlock(sample, 'two')).not.toContain("'one'");
    expect(projectBlock(sample, 'three')).toBeNull();
    expect(projectBlock("{ use: { a: 1 }, name: 'x' }", 'x')).toBeNull();
  });
});

// CI and the local gate run the same browser tests (#339). The `@layout` tag, `test:e2e:ci`, `gate:ci` and the
// config's `cliGrepInvert()` existed so CI could skip the geometry specs written against Windows font metrics;
// those specs are gone (0006 rule 11), and the workflows run the gate's steps. This pin fails when any piece of
// a CI-only subset comes back. The workflow steps themselves are pinned above (the jobs run the gate's steps as npm leaf
// scripts, and each gate-repeat copy job's steps equal its gate.yml job's).

/** The lines of a source that are not blank and not whole-line `//` or `#` comments. */
const codeOnly = (text: string): string =>
  text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !/^\s*(?:\/\/|#)/.test(line))
    .join('\n');

/** A filter on which tests a run keeps: Playwright's `grep`, `grepInvert` or the CLI forms, and the old helper. */
const TEST_FILTER = /\bgrep\w*\b|--grep|\bcliGrepInvert\b|(?:^|\s)-gv\b/i;
/** What a CI-only subset of the gate is spelled with. */
const CI_SUBSET = /gate:ci|test:e2e:ci|@layout|--grep/;

/** What breaks the claim that CI and the local gate run the same browser tests, one line each. */
function sameBrowserTestsProblems(input: {
  config: string;
  specs: Record<string, string>;
  scripts: Record<string, string>;
  workflows: Record<string, string>;
}): string[] {
  const problems: string[] = [];
  if (TEST_FILTER.test(codeOnly(input.config))) problems.push(`${CONFIG_FILE}: filters tests with grep or grepInvert`);
  for (const [file, text] of Object.entries(input.specs)) {
    if (text.includes('@layout')) problems.push(`${file}: names @layout`);
  }
  for (const [name, text] of Object.entries(input.scripts)) {
    if (name === 'gate:ci' || name === 'test:e2e:ci') problems.push(`package.json: has the script ${name}`);
    else if (CI_SUBSET.test(text)) problems.push(`package.json: script ${name} runs a subset of the tests`);
  }
  for (const [file, text] of Object.entries(input.workflows)) {
    if (CI_SUBSET.test(codeOnly(text))) problems.push(`${file}: names a CI-only subset of the gate`);
  }
  return problems;
}

describe('CI and the local gate run the same browser tests (#339)', () => {
  const workflows = (): Record<string, string> => Object.fromEntries(workflowFiles().map((file) => [file, workflowText(file)]));

  it('no project filters tests, no spec names @layout, and package.json and the workflows have no CI-only subset', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const specs = e2eSpecs();
    const flows = workflows();
    // The scan sees what it scans, or an empty tree would pass.
    expect(Object.keys(specs).length).toBeGreaterThan(20);
    expect(Object.keys(scripts)).toEqual(expect.arrayContaining(['gate', 'test:e2e']));
    expect(Object.keys(flows)).toEqual(expect.arrayContaining([GATE_FILE, REPEAT_FILE]));
    expect(projectNames(read(CONFIG_FILE))).toEqual(['chromium', 'serial']);

    expect(sameBrowserTestsProblems({ config: read(CONFIG_FILE), specs, scripts, workflows: flows })).toEqual([]);
  });

  it('the check can fail: each piece of the old CI subset is named', () => {
    const config = "export default defineConfig({ projects: [{ name: 'chromium' }, { name: 'serial' }] });";
    const specs = { 'tests/e2e/a.spec.ts': "test.describe('x', () => {});" };
    const scripts = { gate: 'npm run check && npm run test:e2e', 'test:e2e': 'playwright test' };
    const gateYml = '      - name: Gate\n        run: npm run gate\n';
    const good = { config, specs, scripts, workflows: { 'gate.yml': gateYml } };
    expect(sameBrowserTestsProblems(good)).toEqual([]);

    // A grep filter on a project, at the top, the old helper; the same words in a comment are allowed.
    const withSerial = (extra: string): string => config.replace("{ name: 'serial' }", `{ name: 'serial', ${extra} }`);
    expect(sameBrowserTestsProblems({ ...good, config: withSerial('grepInvert: /@x/') })).toEqual([`${CONFIG_FILE}: filters tests with grep or grepInvert`]);
    expect(sameBrowserTestsProblems({ ...good, config: withSerial('grepInvert: cliGrepInvert()') })).toHaveLength(1);
    expect(sameBrowserTestsProblems({ ...good, config: config.replace('projects', 'grep: /a/, projects') })).toHaveLength(1);
    expect(sameBrowserTestsProblems({ ...good, config: `${config}\nconst x = cliGrepInvert();` })).toHaveLength(1);
    expect(sameBrowserTestsProblems({ ...good, config: `// no grepInvert here\n${config}` })).toEqual([]);

    // The tag in a spec.
    expect(
      sameBrowserTestsProblems({ ...good, specs: { 'tests/e2e/a.spec.ts': "test.describe('x', { tag: '@layout' }, () => {});" } }),
    ).toEqual(['tests/e2e/a.spec.ts: names @layout']);

    // The two scripts, and a script that filters by hand.
    expect(sameBrowserTestsProblems({ ...good, scripts: { ...scripts, 'gate:ci': 'npm run check && npm run test:e2e:ci' } })).toEqual([
      'package.json: has the script gate:ci',
    ]);
    expect(sameBrowserTestsProblems({ ...good, scripts: { ...scripts, 'test:e2e:ci': 'playwright test' } })).toEqual([
      'package.json: has the script test:e2e:ci',
    ]);
    expect(sameBrowserTestsProblems({ ...good, scripts: { ...scripts, 'test:e2e': 'playwright test --grep-invert @layout' } })).toEqual([
      'package.json: script test:e2e runs a subset of the tests',
    ]);

    // A workflow that runs the old command, in a step or in a `run: |` block; the same words in a comment are allowed.
    const named = ['gate.yml: names a CI-only subset of the gate'];
    expect(sameBrowserTestsProblems({ ...good, workflows: { 'gate.yml': gateYml.replace('npm run gate', 'npm run gate:ci') } })).toEqual(named);
    expect(
      sameBrowserTestsProblems({ ...good, workflows: { 'gate.yml': '      - run: |\n          npx playwright test --grep-invert @layout\n' } }),
    ).toEqual(named);
    expect(sameBrowserTestsProblems({ ...good, workflows: { 'gate.yml': `# gate:ci is gone\n${gateYml}` } })).toEqual([]);
  });
});
