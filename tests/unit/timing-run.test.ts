import { describe, expect, it } from 'vitest';

import { measureUntilCeiling } from '../support/timing-run';

// A scripted clock: each call to `now()` returns the next instant, so one measured call reads two
// (before, after) and its time is the difference. Per call durations are given, not instants.
function clockOf(durations: number[]): () => number {
  const instants: number[] = [];
  let at = 0;
  for (const duration of durations) {
    instants.push(at, at + duration);
    at += duration + 1000;
  }
  return () => {
    const next = instants.shift();
    if (next === undefined) {
      throw new Error('the fake clock ran out of instants');
    }
    return next;
  };
}

describe('measureUntilCeiling', () => {
  it('returns null and runs every call when each is under the ceiling', async () => {
    const ran: string[] = [];
    const breach = await measureUntilCeiling(100, clockOf([10, 99.9, 0]), async (measure) => {
      for (const name of ['a', 'b', 'c']) {
        await measure(name, async () => ran.push(name));
      }
    });

    expect(breach).toBeNull();
    expect(ran).toEqual(['a', 'b', 'c']);
  });

  it('hands back the call value and its time', async () => {
    let seen: { value: string; ms: number } | undefined;
    await measureUntilCeiling(100, clockOf([42]), async (measure) => {
      seen = await measure('a', async () => 'result');
    });

    expect(seen).toEqual({ value: 'result', ms: 42 });
  });

  it('a call at exactly the ceiling is a breach', async () => {
    const breach = await measureUntilCeiling(100, clockOf([100]), async (measure) => {
      await measure('exact', async () => undefined);
    });

    expect(breach).toEqual({ call: 'exact', ms: 100 });
  });

  it('a call just under the ceiling is not a breach', async () => {
    const breach = await measureUntilCeiling(100, clockOf([99.99]), async (measure) => {
      await measure('under', async () => undefined);
    });

    expect(breach).toBeNull();
  });

  it('returns the first breach by name and time and invokes no later call', async () => {
    const ran: string[] = [];
    const breach = await measureUntilCeiling(100, clockOf([5, 250, 300]), async (measure) => {
      for (const name of ['fast', 'slow', 'slower', 'never']) {
        await measure(name, async () => ran.push(name));
      }
    });

    expect(breach).toEqual({ call: 'slow', ms: 250 });
    expect(ran).toEqual(['fast', 'slow']);
  });

  it('ends the body at the breach: code after the measured call does not run', async () => {
    let after = false;
    await measureUntilCeiling(100, clockOf([500]), async (measure) => {
      await measure('slow', async () => undefined);
      after = true;
    });

    expect(after).toBe(false);
  });

  it("rethrows a call's own error unchanged, never as a breach", async () => {
    const own = new Error('database is down');

    await expect(
      measureUntilCeiling(100, clockOf([5000]), async (measure) => {
        await measure('failing', async () => {
          throw own;
        });
      }),
    ).rejects.toBe(own);
  });

  it("rethrows the body's own error unchanged", async () => {
    const own = new Error('assertion in the body');

    await expect(
      measureUntilCeiling(100, clockOf([]), async () => {
        throw own;
      }),
    ).rejects.toBe(own);
  });
});
