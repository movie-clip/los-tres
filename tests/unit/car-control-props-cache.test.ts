import { beforeEach, describe, expect, it, vi } from 'vitest';

import { startRequest } from '../support/next-request';

// S17.4 fix round (D-25, 10-integration § risks): the header's car control and the home's car action
// read one `getCarControlProps()`, and that is true only while it is wrapped in React `cache()`.
// Outside a server render the real `cache()` does not memoise (06-design § Risks), so no test can
// watch the real one dedupe. This file does the two things that can be observed:
//
//   1. `react`'s `cache` is replaced by a recorder that also memoises its function once per module
//      load (one module load is one "request" here), and the test asserts the export is one of the
//      functions `cache()` returned. Dropping `cache(...)` leaves the raw async function, which the
//      recorder never saw, so this fails the moment the wrapper goes.
//   2. With the memoising recorder in place, the header render and a second read (the home's) build
//      the control's props once: one `Car` translator, one vehicles read, one object. That is the
//      consequence the wrapper exists for, and it fails if the builder is called twice for any other
//      reason too (a second builder, a read moved out of the cached function).
//
// What this does not prove: that Next's real `cache()` dedupes inside a request. That is React's
// own contract; the pin is that the code asks for it.

const seen = vi.hoisted(() => ({
  /** Every function `cache()` returned since the module was loaded. */
  wrapped: [] as unknown[],
  /** `getTranslations` namespaces asked for, in order. */
  namespaces: [] as string[],
  /** `readActiveVehicles` calls. */
  vehicleReads: 0,
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    cache: (fn: (...args: unknown[]) => unknown) => {
      let built = false;
      let memo: unknown;
      const memoised = (...args: unknown[]) => {
        if (!built) {
          memo = fn(...args);
          built = true;
        }
        return memo;
      };
      seen.wrapped.push(memoised);
      return memoised;
    },
  };
});

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

vi.mock('@/server/car/vehicles', () => ({
  readActiveVehicles: async () => {
    seen.vehicleReads += 1;
    return [];
  },
}));

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) => {
      seen.namespaces.push(namespace);
      return createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown;
    },
  };
});

vi.mock('@/config/site', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/site')>()),
  getSiteName: () => 'Sitio de prueba',
}));

// S20.3: PublicChrome also reads the footer's categories; an empty list here, no database.
vi.mock('@/server/catalogue/footer-categories', () => ({ getFooterCategories: async () => [] }));

/** A fresh load of the module is a fresh request: its `cache()` memos start empty. */
async function freshChrome() {
  vi.resetModules();
  seen.wrapped.length = 0;
  seen.namespaces.length = 0;
  seen.vehicleReads = 0;
  return import('@/app/PublicChrome');
}

beforeEach(() => {
  startRequest();
});

describe('the car control props are built once per request (S17.4, D-25)', () => {
  it('wraps getCarControlProps in React cache(), and so getPickerOptions it reads (06-design § Car action data)', async () => {
    const chrome = await freshChrome();

    expect(seen.wrapped).toContain(chrome.getCarControlProps);
    expect(seen.wrapped).toContain(chrome.getPickerOptions);
    // getPickerLabels is not cached and must not be mistaken for the others by the check above.
    expect(seen.wrapped).not.toContain(chrome.getPickerLabels);
  });

  it('shares one build between the header and a second reader: one Car translator, one vehicles read, one object', async () => {
    const chrome = await freshChrome();
    const { renderToStaticMarkup } = await import('react-dom/server');

    // The header reads it through PublicChrome, the home reads it directly (page.tsx).
    renderToStaticMarkup(await chrome.PublicChrome({ children: null }));
    const fromHome = await chrome.getCarControlProps();
    const again = await chrome.getCarControlProps();

    expect(seen.namespaces.filter((namespace) => namespace === 'Car')).toHaveLength(1);
    expect(seen.vehicleReads).toBe(1);
    expect(again).toBe(fromHome);
  });

  it('gives the memoising stand-in something to catch: an uncached builder would run per call (non-vacuity)', async () => {
    await freshChrome();
    const { cache } = await import('react');
    let runs = 0;
    const raw = async () => (runs += 1);
    const cached = cache(raw);

    await raw();
    await raw();
    expect(runs).toBe(2);
    runs = 0;
    await cached();
    await cached();
    expect(runs).toBe(1);
    expect(seen.wrapped).toContain(cached);
    expect(seen.wrapped).not.toContain(raw);
  });
});
