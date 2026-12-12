import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KeySettingError } from '@/config/auth';

// US-10.3 (T10.3.4), test target 3: what the migrate command prints and exits with. The CLI main runs on
// import, so each case imports a fresh copy and awaits the close of the pool, the last thing `runCli`
// does. The migrations and the pool are replaced: the conversion itself is an integration test
// (feed-address-conversion.test.ts).

const hoisted = vi.hoisted(() => ({ runMigrations: vi.fn(), closed: () => {} }));

vi.mock('@/db/client', () => ({ getDb: () => ({}), closeDb: async () => hoisted.closed() }));
vi.mock('@/db/migrate', () => ({ runMigrations: hoisted.runMigrations }));

let savedArgv: string[];
let savedExitCode: typeof process.exitCode;

beforeEach(() => {
  savedArgv = process.argv;
  savedExitCode = process.exitCode;
  process.exitCode = undefined;
  hoisted.runMigrations.mockReset();
});
afterEach(() => {
  process.argv = savedArgv;
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
});

async function runMigrateCli() {
  const out = vi.spyOn(console, 'log').mockImplementation(() => {});
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.argv = ['node', 'migrate.js'];
  const closed = new Promise<void>((resolve) => {
    hoisted.closed = resolve;
  });
  vi.resetModules();
  await import('@/cli/migrate');
  await closed;
  return { exitCode: process.exitCode, stdout: out.mock.calls.map(String), stderr: err.mock.calls.map(String) };
}

describe('the migrate command (US-10.3)', () => {
  it('hands the sealing in, and prints the count before the usual line when addresses were sealed (AC 5)', async () => {
    hoisted.runMigrations.mockResolvedValue({ sealedFeedAddresses: 3 });
    expect(await runMigrateCli()).toEqual({
      exitCode: 0,
      stdout: ['migrate: sealed 3 feed addresses', 'migrate: up to date'],
      stderr: [],
    });
    expect(hoisted.runMigrations.mock.calls[0][1]).toEqual({ sealFeedAddress: expect.any(Function) });
  });

  it('prints only the usual line when there was nothing to seal (AC 7, 9)', async () => {
    hoisted.runMigrations.mockResolvedValue({ sealedFeedAddresses: 0 });
    expect(await runMigrateCli()).toEqual({ exitCode: 0, stdout: ['migrate: up to date'], stderr: [] });
  });

  it.each(['is not set', 'is too short', 'is the same as AUTH_SECRET'] as const)(
    'a key that %s is one line and exit 1 (AC 8)',
    async (problem) => {
      // The fresh copy of the CLI has its own error class, so the rejection is made from that copy.
      hoisted.runMigrations.mockImplementation(async () => {
        const fresh: { KeySettingError: typeof KeySettingError } = await import('@/config/auth');
        throw new fresh.KeySettingError(problem);
      });
      expect(await runMigrateCli()).toEqual({
        exitCode: 1,
        stdout: [],
        stderr: [`migrate: failed (DATA_ENCRYPTION_KEY ${problem})`],
      });
    },
  );
});
