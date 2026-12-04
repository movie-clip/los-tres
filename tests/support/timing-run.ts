// The fail-fast rule of the timing tests (`npm run test:timing`): the first measured call at or
// over the ceiling ends the test body, so a regression fails in about one slow call instead of
// running every planned call. Pure: no database, no vitest, no clock of its own; the caller
// hands in `now`.

/** The cell word of the row in progress when a call breached the ceiling. */
export const CUT_SHORT = 'cut short';
/** The cell word of every planned row after the breach. */
export const NOT_MEASURED = 'not measured';

/** The first call at or over the ceiling: its name, as the caller gave it, and its time in ms. */
export type Breach = { call: string; ms: number };

/** Runs `run`, returns its value and its time; at or over the ceiling it records the breach and ends the body. */
export type Measure = <T>(call: string, run: () => Promise<T>) => Promise<{ value: T; ms: number }>;

class CeilingSignal extends Error {
  constructor(readonly breach: Breach) {
    super(`${breach.call} took ${breach.ms} ms`);
  }
}

/** Runs `body`; null when every call was under `ceilingMs`, else the first breach. */
export async function measureUntilCeiling(
  ceilingMs: number,
  now: () => number,
  body: (measure: Measure) => Promise<void>,
): Promise<Breach | null> {
  const raised: { signal: CeilingSignal | null } = { signal: null };
  const measure: Measure = async (call, run) => {
    const started = now();
    const value = await run();
    const ms = now() - started;
    if (ms >= ceilingMs) {
      raised.signal = new CeilingSignal({ call, ms });
      throw raised.signal;
    }
    return { value, ms };
  };
  try {
    await body(measure);
    return null;
  } catch (error) {
    // Only this run's own signal is a breach; any other error is the call's or the body's own.
    if (raised.signal !== null && error === raised.signal) return raised.signal.breach;
    throw error;
  }
}
