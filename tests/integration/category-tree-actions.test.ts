import { revalidatePath } from 'next/cache';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createCategoryAction,
  createGroupAction,
  moveCategoryAction,
  removeNodeAction,
  renameNodeAction,
  reorderNodeAction,
  setFilterSetAction,
  type TreeActionState,
} from '@/app/admin/(shell)/arbol/actions';
import { closeDb } from '@/db/client';
import { signOutAction } from '@/server/auth/actions';

import { SITE_ORIGIN, consoleMethods, createAdmin, expireSessionRow, forge, signInForCookie } from '../support/admin';
import { insertCategory } from '../support/catalogue';
import { categoryForm } from '../support/categories';
import { allCategories, idOf, withFailingCategoryUpdate } from '../support/category-tree';
import { resetDatabase } from '../support/db';
import { nextRequest, redirectOf, startAdminRequest } from '../support/next-request';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4).
vi.setConfig({ testTimeout: 30_000 });

// S18.1 T-5 and T-10, ACs 2, 3 and 49 on the tree actions (seven with S18.4's setFilterSetAction, ACs 3, 4, 8): the role check comes before the form is
// read, another origin is refused, a failure leaves the tree whole and a code in the log, and nothing else.
// The rules of each write are in category-tree-writer.test.ts.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

type Action = (previous: TreeActionState, form: FormData) => Promise<TreeActionState>;
const IDLE: TreeActionState = { status: 'idle' };

beforeEach(async () => {
  await resetDatabase();
  vi.mocked(revalidatePath).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(closeDb);

/** A second group, and for each action a form that writes when the request is allowed. */
async function world(): Promise<[string, Action, Record<string, string | number>][]> {
  const second = await insertCategory({ slug: 'grupo-dos', name: 'Grupo dos', position: 1 });
  const root = await idOf('mantenimiento-del-coche');
  return [
    ['createGroupAction', createGroupAction, { name: 'Grupo nuevo' }],
    ['createCategoryAction', createCategoryAction, { groupId: root, name: 'Categoría nueva' }],
    ['renameNodeAction', renameNodeAction, { id: await idOf('filtros-de-aire'), name: 'Otro nombre' }],
    [
      'reorderNodeAction',
      reorderNodeAction,
      { id: await idOf('aceite-de-motor'), direction: 'down', neighbourId: await idOf('filtros-de-aceite') },
    ],
    ['moveCategoryAction', moveCategoryAction, { id: await idOf('filtros-de-aire'), groupId: second.id }],
    ['removeNodeAction', removeNodeAction, { id: await idOf('filtros-de-combustible') }],
    ['setFilterSetAction', setFilterSetAction, { id: await idOf('filtros-de-aire'), filterSet: 'engine_oil' }],
  ];
}

async function signedIn(): Promise<{ cookie: string; token: string }> {
  await createAdmin();
  return signInForCookie();
}

function capture(): string[] {
  const lines: string[] = [];
  for (const method of consoleMethods) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  return lines;
}

describe('guardrail 3: no valid session is refused before the form is read, and writes nothing (AC 2)', () => {
  it('each action: no cookie, a forged, an expired and a signed-out cookie redirect to sign-in', async () => {
    const cases = await world();
    const before = await allCategories();

    const live = await signedIn();
    const expired = await signInForCookie();
    await expireSessionRow(expired.token);
    const out = await signInForCookie();
    startAdminRequest({ cookie: out.cookie, origin: SITE_ORIGIN });
    await redirectOf(() => signOutAction());

    for (const [name, action, fields] of cases) {
      for (const cookie of [undefined, 'admin.session_token=forged.value', forge(live.cookie), expired.cookie, out.cookie]) {
        startAdminRequest({ cookie, origin: SITE_ORIGIN });
        // A form whose every read throws: the role check must answer before anything is read.
        const untouched = {
          get: vi.fn(() => {
            throw new Error('form read before the role check');
          }),
        } as unknown as FormData;
        expect(await redirectOf(() => action(IDLE, untouched)), `${name} ${cookie}`).toBe('/admin/acceso?aviso=sesion');
        expect(untouched.get).not.toHaveBeenCalled();

        startAdminRequest({ cookie, origin: SITE_ORIGIN });
        expect(await redirectOf(() => action(IDLE, categoryForm(fields))), name).toBe('/admin/acceso?aviso=sesion');
        expect(nextRequest.cookieWrites).toEqual([]);
      }
    }

    expect(await allCategories()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('each action: with the session check unavailable it returns failed and writes nothing', async () => {
    const cases = await world();
    const before = await allCategories();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    vi.stubEnv('AUTH_SECRET', 'short');

    for (const [name, action, fields] of cases) {
      expect(await action(IDLE, categoryForm(fields)), name).toEqual({ status: 'failed' });
    }

    vi.unstubAllEnvs();
    expect(await allCategories()).toEqual(before);
  });
});

describe('a submission from another origin or none is refused and writes nothing (AC 3)', () => {
  it('each action: another origin, the string null, an empty and no origin return failed and log only the refusal', async () => {
    const cases = await world();
    const before = await allCategories();
    const { cookie } = await signedIn();
    const lines = capture();
    const origins = ['https://evil.example', 'null', '', 'http://127.0.0.1:3001', null];

    for (const [name, action, fields] of cases) {
      for (const origin of origins) {
        startAdminRequest({ cookie, origin });
        expect(await action(IDLE, categoryForm(fields)), `${name} ${origin}`).toEqual({ status: 'failed' });
      }
    }

    expect(await allCategories()).toEqual(before);
    expect(lines).toEqual(Array(cases.length * origins.length).fill('admin-category-tree: refused (ORIGIN)'));
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(nextRequest.cookieWrites).toEqual([]);
  });
});

describe('a signed-in call from the site origin writes, and revalidates only the tree screen', () => {
  it('each action answers its result and revalidates /admin/arbol', async () => {
    const cases = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    const lines = capture();

    const statuses: string[] = [];
    for (const [, action, fields] of cases) statuses.push((await action(IDLE, categoryForm(fields))).status);

    expect(statuses).toEqual(['created', 'created', 'renamed', 'reordered', 'moved', 'removed', 'filter_set_saved']);
    expect(revalidatePath).toHaveBeenCalledTimes(cases.length);
    expect(vi.mocked(revalidatePath).mock.calls.every((call) => call[0] === '/admin/arbol')).toBe(true);
    expect(lines).toEqual([]);
    expect(nextRequest.cookieWrites).toEqual([]);
  });
});

describe('a write that fails leaves the tree as it was and logs a code only (T-10, AC 49)', () => {
  it('a reorder failing on its second row write rolls back the first, answers failed and logs the code', async () => {
    const cases = await world();
    const reorder = cases.find(([name]) => name === 'reorderNodeAction');
    if (!reorder) throw new Error('setup');
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    const before = await allCategories();
    const lines = capture();

    // The reorder writes filtros-de-aceite to position 0 first, then aceite-de-motor to 1, which fails.
    const state = await withFailingCategoryUpdate(1, () => reorder[1](IDLE, categoryForm(reorder[2])));

    expect(state).toEqual({ status: 'failed' });
    expect(lines).toEqual(['admin-category-tree: failed (P0001)']);
    expect(JSON.stringify(state)).not.toMatch(/boom|Aceite/);
    expect(await allCategories()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('a filter-set save failing on its write keeps the value, answers failed and logs the code only (S18.4 AC 8)', async () => {
    const aceite = await idOf('aceite-de-motor');
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    const before = await allCategories();
    const lines = capture();

    // The engine-oil category sits at position 0, so the trigger fails its update, the message holding its name.
    const state = await withFailingCategoryUpdate(0, () =>
      setFilterSetAction(IDLE, categoryForm({ id: aceite, filterSet: 'none' })),
    );

    expect(state).toEqual({ status: 'failed' });
    expect(lines).toEqual(['admin-category-tree: failed (P0001)']);
    expect(JSON.stringify(state)).not.toMatch(/boom|Aceite/);
    expect(await allCategories()).toEqual(before);
    expect(before.find((row) => row.id === aceite)?.filterSet).toBe('engine_oil');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
