import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CAR_HEADER, PATH_HEADER } from '@/server/car/request';
import type { ActiveVehicle } from '@/server/car/vehicles';

import { startRequest } from '../support/next-request';

// TT-1 (S19.5, T19.5.1, D-2 Q6): the selected car carries the active row's model, generation and
// power, taken from the one vehicles read the context already makes. `getCarContext` runs
// unmocked over the request headers the proxy sets (tests/support/next-request.ts), a counting
// `readActiveVehicles` stand-in (no database) and a real es-ES translator. The vehicles are
// invented here; expected values are written out, never read back from the rows.

const reads = vi.hoisted(() => ({ count: 0 }));

const GOLF: ActiveVehicle = {
  id: 41,
  slug: 'volkswagen-golf-vii-2012-2020-2-0-tdi-150cv',
  make: 'Volkswagen',
  makeSlug: 'volkswagen',
  model: 'Golf',
  modelSlug: 'volkswagen-golf-vii',
  generation: 'VII',
  yearFrom: 2012,
  yearTo: 2020,
  engine: '2.0 TDI',
  fuel: 'diesel',
  powerCv: 150,
};

const CLIO: ActiveVehicle = {
  id: 42,
  slug: 'renault-clio-iv-2012-2019-0-9-tce-90cv',
  make: 'Renault',
  makeSlug: 'renault',
  model: 'Clio',
  modelSlug: 'renault-clio-iv',
  generation: 'IV',
  yearFrom: 2012,
  yearTo: 2019,
  engine: '0.9 TCe',
  fuel: 'gasolina',
  powerCv: 90,
};

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);

vi.mock('@/server/car/vehicles', () => ({
  readActiveVehicles: async () => {
    reads.count += 1;
    return [CLIO, GOLF];
  },
}));

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
  };
});

async function contextFor(slug: string) {
  startRequest({ [CAR_HEADER]: slug, [PATH_HEADER]: '/categoria/aceite-de-motor' });
  const { getCarContext } = await import('@/server/car/context');
  return getCarContext();
}

beforeEach(() => {
  reads.count = 0;
});

describe('getCarContext: the selected car (TT-1)', () => {
  it("carries the active row's model, generation and powerCv beside the finished name", async () => {
    const car = await contextFor(GOLF.slug);

    expect(car).toEqual({
      state: 'selected',
      vehicle: {
        id: 41,
        slug: 'volkswagen-golf-vii-2012-2020-2-0-tdi-150cv',
        makeSlug: 'volkswagen',
        modelSlug: 'volkswagen-golf-vii',
        name: 'Volkswagen Golf VII 2.0 TDI',
        model: 'Golf',
        generation: 'VII',
        powerCv: 150,
      },
      path: '/categoria/aceite-de-motor',
    });
  });

  it('takes the three from the row the slug names, not from another row of the list', async () => {
    const car = await contextFor(CLIO.slug);

    expect(car.state === 'selected' ? car.vehicle : null).toMatchObject({
      model: 'Clio',
      generation: 'IV',
      powerCv: 90,
    });
  });

  it('is unrecognised for a slug that is not in the active list', async () => {
    const car = await contextFor('seat-leon-iii-no-existe');

    expect(car).toEqual({ state: 'unrecognised', raw: 'seat-leon-iii-no-existe', path: '/categoria/aceite-de-motor' });
  });

  it('reads the vehicle list once per context build', async () => {
    await contextFor(GOLF.slug);

    expect(reads.count).toBe(1);
  });
});
