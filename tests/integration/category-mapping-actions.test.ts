import { revalidatePath } from 'next/cache';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  assignCategoryAction,
  createCategoryAndAssignAction,
  markOutsideScopeAction,
  removeCategoryMappingAction,
} from '@/app/admin/(shell)/categorias/actions';
import { eq } from 'drizzle-orm';

import { closeDb, getDb } from '@/db/client';
import { feedCategoryMappings, feeds, offers, products } from '@/db/schema';
import { listCategoryMappingsForAdmin, type CategoryActionState } from '@/server/admin/category-mappings';
import { createCategory, createGroup, reorderNode, removeNode } from '@/server/admin/category-tree';
import { signOutAction } from '@/server/auth/actions';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';

import { SITE_ORIGIN, consoleMethods, createAdmin, expireSessionRow, forge, signInForCookie } from '../support/admin';
import { addressOf } from '../support/catalogue';
import {
  aFeed,
  allRecords,
  categoryBySlug,
  categoryForm,
  fiveTargets,
  productIn,
  rootCategory,
  rowsApartFromCategory,
  withFailingMappingWrites,
  withFailingProductUpdates,
} from '../support/categories';
import { allCategories, childSlugs, rowOf } from '../support/category-tree';
import { resetDatabase } from '../support/db';
import { nextRequest, redirectOf, startAdminRequest } from '../support/next-request';

// A hang guard set at over ten times the slowest test of this file (0006, rule 4); the Vitest
// default of 5 s is not.
vi.setConfig({ testTimeout: 30_000 });

// S4.2 (T4.2.3), ACs 1 to 8, 45 and 49 on the three actions: the role check comes before the
// form is read, another origin is refused, the target is one of the five, a crafted request
// cannot set anything the screen does not offer, and a failure leaves a code and nothing else.
// The effect on products is in category-mapping-writer.test.ts.

vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

type Action = (previous: CategoryActionState, form: FormData) => Promise<CategoryActionState>;
type World = Awaited<ReturnType<typeof world>>;
type Fields = Record<string, string | number>;
const IDLE: CategoryActionState = { status: 'idle' };
const KEY = 'KEY-SENTINEL-77d2';
const CAT = 'Filtros';
const NEW_NAME = 'Pastillas de freno';

/**
 * Each action with the valid form it is called with (S18.2 design § Test targets): the existing three keep
 * the S4.2 form; the create-and-map action gets an existing group, a carried feed category and a fresh
 * name, so a missing check would create a category and the test proves the check by its absence.
 */
const ACTIONS: [string, Action, (w: World) => Fields][] = [
  ['assignCategoryAction', assignCategoryAction, (w) => w.fields],
  [
    'createCategoryAndAssignAction',
    createCategoryAndAssignAction,
    (w) => ({ feedId: w.feedId, feedCategory: CAT, name: NEW_NAME, groupId: w.root.id }),
  ],
  ['markOutsideScopeAction', markOutsideScopeAction, (w) => w.fields],
  ['removeCategoryMappingAction', removeCategoryMappingAction, (w) => w.fields],
];

beforeEach(async () => {
  await resetDatabase();
  vi.mocked(revalidatePath).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeDb();
});

async function signedIn(): Promise<{ cookie: string; token: string }> {
  await createAdmin();
  return signInForCookie();
}

/** A feed carrying one category on one product, whose address holds a planted key, plus the submission that names it. */
async function world() {
  const [aceite] = await fiveTargets();
  const root = await rootCategory();
  const { feedId } = await aFeed({ url: `https://feeds.example/uno.csv?apikey=${KEY}` });
  const product = await productIn(feedId, CAT);
  return { aceite, root, feedId, product, fields: { feedId, feedCategory: CAT, target: aceite.id } };
}

/** Everything of a feed's address that may show nowhere: as typed, its planted key, the sealed text and the stand-in (US-10.3, AC 29). */
async function addressNeedles(feedId: number): Promise<string[]> {
  const [row] = await getDb().select().from(feeds).where(eq(feeds.id, feedId));
  const needles = [await addressOf(row), KEY, 'apikey', 'feeds.example', row.sealedUrl ?? '', row.url];
  expect(needles).not.toContain('');
  return needles;
}

function expectNoNeedle(text: string, needles: string[]) {
  for (const needle of needles) expect(text, `holds ${needle.slice(0, 12)}...`).not.toContain(needle);
}

async function snapshot() {
  return {
    records: await allRecords(),
    categories: await categoryBySlug(),
    rows: await rowsApartFromCategory(),
    tree: await allCategories(),
  };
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

describe('a request with no valid session is refused before the form is read, and writes nothing (AC 2)', () => {
  it.each(ACTIONS)('%s: no cookie, a forged, an expired and a signed-out cookie redirect to sign-in', async (_name, action, formOf) => {
    const fields = formOf(await world());
    const before = await snapshot();

    const live = await signedIn();
    const expired = await signInForCookie();
    await expireSessionRow(expired.token);
    const out = await signInForCookie();
    startAdminRequest({ cookie: out.cookie, origin: SITE_ORIGIN });
    await redirectOf(() => signOutAction());

    for (const cookie of [undefined, 'admin.session_token=forged.value', forge(live.cookie), expired.cookie, out.cookie]) {
      startAdminRequest({ cookie, origin: SITE_ORIGIN });
      // A form whose every read throws: the role check must answer before anything is read.
      const untouched = {
        get: vi.fn(() => {
          throw new Error('form read before the role check');
        }),
      } as unknown as FormData;
      expect(await redirectOf(() => action(IDLE, untouched)), String(cookie)).toBe('/admin/acceso?aviso=sesion');
      expect(untouched.get).not.toHaveBeenCalled();

      startAdminRequest({ cookie, origin: SITE_ORIGIN });
      expect(await redirectOf(() => action(IDLE, categoryForm(fields)))).toBe('/admin/acceso?aviso=sesion');
      expect(nextRequest.cookieWrites).toEqual([]);
    }

    expect(await snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each(ACTIONS)('%s: with the session check unavailable it returns failed and writes nothing', async (_name, action, formOf) => {
    const fields = formOf(await world());
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    vi.stubEnv('AUTH_SECRET', 'short');

    const state = await action(IDLE, categoryForm(fields));

    expect(state.status).toBe('failed');
    vi.unstubAllEnvs();
    expect(await snapshot()).toEqual(before);
  });
});

describe('a submission from another origin is refused and writes nothing (AC 3)', () => {
  it.each(ACTIONS)('%s: another origin, the string null and no origin all return failed and log only the refusal', async (_name, action, formOf) => {
    const w = await world();
    const fields = formOf(w);
    const needles = await addressNeedles(w.feedId);
    const before = await snapshot();
    const { cookie } = await signedIn();
    const lines = capture();

    for (const origin of ['https://evil.example', 'null', 'http://127.0.0.1:3001', '', null]) {
      startAdminRequest({ cookie, origin });
      const state = await action(IDLE, categoryForm(fields));
      expect(state.status, String(origin)).toBe('failed');
      expectNoNeedle(JSON.stringify(state), needles);
    }

    expect(await snapshot()).toEqual(before);
    expect(lines).toEqual(Array(5).fill('admin-categories: refused (ORIGIN)'));
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(nextRequest.cookieWrites).toEqual([]);
  });
});

describe('a signed-in call from the site origin saves, and revalidates only the admin screen (AC 18 to 21, 49)', () => {
  it('assigns, marks outside scope and removes through the three actions, with a state the screen can word', async () => {
    const { aceite, feedId, product, fields } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const mapped = await assignCategoryAction(IDLE, categoryForm(fields));
    expect(mapped).toMatchObject({
      status: 'saved',
      feedId,
      feedCategory: CAT,
      previous: { kind: 'not_reviewed' },
      stored: { kind: 'mapped', targetId: aceite.id, targetName: aceite.name },
      productsChanged: 1,
    });
    expect((await categoryBySlug())[product.slug]).toBe(aceite.id);

    const again = await assignCategoryAction(IDLE, categoryForm(fields));
    expect(again).toMatchObject({ status: 'unchanged', stored: { kind: 'mapped', targetId: aceite.id } });

    const marked = await markOutsideScopeAction(IDLE, categoryForm({ feedId, feedCategory: CAT }));
    expect(marked).toMatchObject({ status: 'saved', stored: { kind: 'outside' }, productsChanged: 1 });

    const removed = await removeCategoryMappingAction(IDLE, categoryForm({ feedId, feedCategory: CAT }));
    expect(removed).toMatchObject({ status: 'saved', stored: { kind: 'not_reviewed' }, productsChanged: null });

    expect(revalidatePath).toHaveBeenCalledTimes(3);
    expect(vi.mocked(revalidatePath).mock.calls.every((call) => call[0] === '/admin/categorias')).toBe(true);
    expect(nextRequest.cookieWrites).toEqual([]);
  });

  it('answers a refusal or an unchanged state without revalidating, and never holds the feed address', async () => {
    const { feedId, fields } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const states = [
      await assignCategoryAction(IDLE, categoryForm({ ...fields, target: '' })),
      await removeCategoryMappingAction(IDLE, categoryForm({ feedId, feedCategory: CAT })),
      await assignCategoryAction(IDLE, categoryForm({ ...fields, feedCategory: 'No existe' })),
    ];

    expect(states.map((state) => state.status)).toEqual(['refused', 'unchanged', 'refused']);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(JSON.stringify(states)).not.toMatch(/KEY|apikey|feeds\.example/);
    expectNoNeedle(JSON.stringify(states), await addressNeedles(feedId));
  });
});

// S18.1 (T18.1.4, ACs 46 to 48): the targets are the categories of the tree, never a group; the five
// starting ones are categories of the tree, so each is still accepted.
describe('a target is accepted only if it is a category of the tree (AC 4; S18.1 AC 46 to 48)', () => {
  it('accepts each of the five', async () => {
    const targets = await fiveTargets();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    for (const target of targets) {
      const { feedId } = await aFeed();
      await productIn(feedId, CAT);
      const state = await assignCategoryAction(IDLE, categoryForm({ feedId, feedCategory: CAT, target: target.id }));
      expect(state, target.slug).toMatchObject({ status: 'saved', stored: { kind: 'mapped', targetId: target.id } });
    }
  });

  it('lists every category of the tree as a target, in the tree order, and never a group', async () => {
    const root = await rootCategory();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    const pastillas = await createCategory(categoryForm({ groupId: group.id, name: 'Pastillas de freno' }));
    const discos = await createCategory(categoryForm({ groupId: root.id, name: 'Discos' }));
    if (pastillas.status !== 'created' || discos.status !== 'created') throw new Error('setup');
    // Groups first: Frenos ahead of Mantenimiento del coche.
    expect(await reorderNode(categoryForm({ id: group.id, direction: 'up', neighbourId: root.id }))).toMatchObject({
      status: 'reordered',
    });

    const { targets } = await listCategoryMappingsForAdmin();

    const five = await fiveTargets();
    expect(targets).toEqual([
      { id: pastillas.id, name: 'Pastillas de freno', groupId: group.id, groupName: 'Frenos' },
      ...five.map(({ id, name }) => ({ id, name, groupId: root.id, groupName: root.name })),
      { id: discos.id, name: 'Discos', groupId: root.id, groupName: root.name },
    ]);
  });

  it('accepts a category the admin created, and its product is public only under the visibility rule', async () => {
    const root = await rootCategory();
    const created = await createCategory(categoryForm({ groupId: root.id, name: 'Pastillas de freno' }));
    if (created.status !== 'created') throw new Error('setup');
    const { feedId } = await aFeed({ approved: false });
    const product = await productIn(feedId, CAT);
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const state = await assignCategoryAction(IDLE, categoryForm({ feedId, feedCategory: CAT, target: created.id }));

    expect(state).toMatchObject({ status: 'saved', stored: { kind: 'mapped', targetId: created.id, targetName: 'Pastillas de freno' } });
    expect((await categoryBySlug())[product.slug]).toBe(created.id);
    // The feed is not approved, so the category still has no public product and no page.
    expect(await getPublicCategoryPage('pastillas-de-freno', 1, null, 'price-asc')).toBeNull();
    await getDb().update(feeds).set({ isApproved: true }).where(eq(feeds.id, feedId));
    expect(await getPublicCategoryPage('pastillas-de-freno', 1, null, 'price-asc')).toMatchObject({ productCount: 1 });
  });

  it('refuses a group the admin created, the root, a missing id and a value that is not a whole number, and writes nothing', async () => {
    const { fields } = await world();
    const root = await rootCategory();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const invalid = [String(group.id), String(root.id), '2000000000', 'abc', '1.5', '-1', '0', ' 7', '2147483648', '1e3', '0x10'];
    for (const target of invalid) {
      const state = await assignCategoryAction(IDLE, categoryForm({ ...fields, target }));
      expect(state, target).toMatchObject({ status: 'refused', reason: 'target_invalid' });
    }
    expect(await snapshot()).toEqual(before);
  });

  it('answers target_required for an empty or absent target, and writes nothing', async () => {
    const { feedId } = await world();
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    expect(await assignCategoryAction(IDLE, categoryForm({ feedId, feedCategory: CAT, target: '' }))).toMatchObject({
      status: 'refused',
      reason: 'target_required',
    });
    expect(await assignCategoryAction(IDLE, categoryForm({ feedId, feedCategory: CAT }))).toMatchObject({
      status: 'refused',
      reason: 'target_required',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('does not need a target to mark outside scope or to remove, and ignores one if sent', async () => {
    const { feedId, aceite } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    expect(await markOutsideScopeAction(IDLE, categoryForm({ feedId, feedCategory: CAT, target: aceite.id }))).toMatchObject({
      status: 'saved',
      stored: { kind: 'outside' },
    });
    expect((await allRecords())[0].categoryId).toBeNull();
  });
});

describe('a crafted submission cannot set anything the screen does not offer (AC 5)', () => {
  it('writes the one record and the categories, and ignores every other field', async () => {
    const { feedId, aceite, product, fields } = await world();
    const before = await rowsApartFromCategory();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const state = await assignCategoryAction(
      IDLE,
      categoryForm({
        ...fields,
        productId: product.id,
        categoryId: 1,
        category_id: 1,
        isHidden: 'true',
        is_hidden: 'true',
        isApproved: 'true',
        inReview: 'true',
        isDemo: 'true',
        slug: 'otro-slug',
        title: 'Otro titulo',
        url: 'https://evil.example/',
        intent: 'remove',
        shopId: 999,
      }),
    );

    expect(state).toMatchObject({ status: 'saved', stored: { kind: 'mapped', targetId: aceite.id } });
    expect(await allRecords()).toMatchObject([{ feedId, feedCategory: CAT, categoryId: aceite.id }]);
    expect((await categoryBySlug())[product.slug]).toBe(aceite.id);
    expect(await rowsApartFromCategory()).toEqual(before);
  });

  it('cannot reach a product by name: a form with only a product id writes nothing', async () => {
    const { product } = await world();
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    for (const [, action] of ACTIONS) {
      const state = await action(IDLE, categoryForm({ productId: product.id, categoryId: 1, target: 1 }));
      expect(state.status).toBe('refused');
    }
    expect(await snapshot()).toEqual(before);
  });
});

describe('a submission naming a feed or a category the screen would not list is refused (AC 6, 7, 8)', () => {
  it.each(ACTIONS)('%s: a feed that does not exist is refused with nothing written', async (_name, action, formOf) => {
    const fields = formOf(await world());
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    for (const feedId of ['2000000000', '0', '-1', 'abc', '1.5', '']) {
      const state = await action(IDLE, categoryForm({ ...fields, feedId }));
      expect(state, feedId).toMatchObject({ status: 'refused', reason: 'gone' });
    }
    expect(await snapshot()).toEqual(before);
  });

  it.each(ACTIONS)('%s: an empty or blank feed category is refused with nothing written', async (_name, action, formOf) => {
    const fields = formOf(await world());
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    for (const feedCategory of ['', ' ', '   ', '\t', ' \n ']) {
      const state = await action(IDLE, categoryForm({ ...fields, feedCategory }));
      expect(state, JSON.stringify(feedCategory)).toMatchObject({ status: 'refused', reason: 'gone', feedCategory: null });
    }
    expect(await action(IDLE, categoryForm({ feedId: fields.feedId, target: fields.target }))).toMatchObject({ status: 'refused', reason: 'gone' });
    expect(await snapshot()).toEqual(before);
  });

  it.each(ACTIONS)('%s: a category the feed does not carry, in any case, is refused with nothing written', async (_name, action, formOf) => {
    const fields = formOf(await world());
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    for (const feedCategory of ['No existe', 'filtros', 'FILTROS', 'Filtro', 'Filtros >']) {
      const state = await action(IDLE, categoryForm({ ...fields, feedCategory }));
      expect(state, feedCategory).toMatchObject({ status: 'refused', reason: 'gone', feedCategory });
    }
    expect(await snapshot()).toEqual(before);
  });

  it('a string another feed carries is not listed for this feed, so it is refused here', async () => {
    const { fields } = await world();
    const other = await aFeed();
    await productIn(other.feedId, 'Solo del otro');
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    expect(await assignCategoryAction(IDLE, categoryForm({ ...fields, feedCategory: 'Solo del otro' }))).toMatchObject({
      status: 'refused',
      reason: 'gone',
    });
    expect(await allRecords()).toEqual([]);
  });

  it('surrounding white space is folded: " Filtros " saves the record under "Filtros"', async () => {
    const { feedId, aceite, product } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const state = await assignCategoryAction(IDLE, categoryForm({ feedId, feedCategory: `  ${CAT}\t`, target: aceite.id }));

    expect(state).toMatchObject({ status: 'saved', feedCategory: CAT });
    expect(await allRecords()).toMatchObject([{ feedCategory: CAT }]);
    expect((await categoryBySlug())[product.slug]).toBe(aceite.id);
  });

  it('a record no offer carries is still listed, so it can be changed and removed (AC 8 with AC 17)', async () => {
    const { feedId, fields } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    await assignCategoryAction(IDLE, categoryForm(fields));
    await getDb().delete(offers);

    expect(await removeCategoryMappingAction(IDLE, categoryForm({ feedId, feedCategory: CAT }))).toMatchObject({ status: 'saved' });
    expect(await allRecords()).toEqual([]);
  });
});

describe('a write that throws returns failed and logs a code only (AC 45)', () => {
  it.each(ACTIONS)('%s: the state is failed, the log is the fixed prefix and the code, and nothing is half-changed', async (_name, action, formOf) => {
    const w = await world();
    const { feedId, aceite } = w;
    const fields = formOf(w);
    // Start from a mapped state so every action has a product to move.
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    await assignCategoryAction(IDLE, categoryForm({ feedId, feedCategory: CAT, target: aceite.id }));
    const before = await snapshot();
    const lines = capture();
    vi.mocked(revalidatePath).mockClear();
    const target = (await fiveTargets())[1].id;
    const needles = await addressNeedles(feedId);

    const state = await withFailingProductUpdates(() => action(IDLE, categoryForm({ ...fields, target })));

    expectNoNeedle(JSON.stringify(state), needles);
    expectNoNeedle(lines.join('\n'), needles);
    expect(state).toEqual({ status: 'failed', feedId, feedCategory: CAT });
    expect(JSON.stringify(state)).not.toMatch(/KEY|apikey|boom|feeds\.example/);
    expect(lines).toEqual(['admin-categories: failed (P0001)']);
    expect(await snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ['a product update', withFailingProductUpdates, () => getDb().update(products).set({ categoryId: null })],
    ['a mapping record write', withFailingMappingWrites, () => getDb().update(feedCategoryMappings).set({ categoryId: null })],
  ])('the error of %s that fails holds every form of the address, so the checks on it can fail', async (_name, withFailing, write) => {
    const { feedId, fields } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    await assignCategoryAction(IDLE, categoryForm(fields));
    const needles = await addressNeedles(feedId);

    const message = await withFailing(() =>
      write().then(
        () => '',
        (error: unknown) => (error as { cause: Error }).cause.message,
      ),
    );

    for (const needle of needles) {
      expect(message).toContain(needle);
      expect(() => expectNoNeedle(message, [needle])).toThrow();
    }
  });

  it('logs nothing for a validation refusal', async () => {
    const { fields } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    const lines = capture();

    await assignCategoryAction(IDLE, categoryForm({ ...fields, target: '' }));
    await assignCategoryAction(IDLE, categoryForm({ ...fields, feedCategory: `x ${KEY}` }));
    await removeCategoryMappingAction(IDLE, categoryForm({ feedId: 2000000000, feedCategory: CAT }));

    expect(lines).toEqual([]);
  });
});

// S18.2 (T18.2.1): the create-and-map action. Its role, origin, row and failure checks run in the
// it.each tables above; here what is its own. The writer's rules are in category-create-and-map.test.ts.
describe('the create-and-map action (S18.2)', () => {
  it('creates the category, maps the row to it, and revalidates the mapping screen and the tree (AC 19, 32; D-9)', async () => {
    const { feedId, root, product } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    const lines = capture();

    const state = await createCategoryAndAssignAction(
      IDLE,
      categoryForm({ feedId, feedCategory: CAT, name: NEW_NAME, groupId: root.id }),
    );

    const created = await rowOf('pastillas-de-freno');
    expect(state).toEqual({
      status: 'created',
      feedId,
      feedCategory: CAT,
      previous: { kind: 'not_reviewed' },
      stored: { kind: 'mapped', targetId: created.id, targetName: NEW_NAME },
      productsChanged: 1,
      category: { id: created.id, name: NEW_NAME, slug: 'pastillas-de-freno', groupId: root.id, groupName: root.name },
    });
    expect((await categoryBySlug())[product.slug]).toBe(created.id);
    expect(vi.mocked(revalidatePath).mock.calls.map((call) => call[0]).sort()).toEqual(['/admin/arbol', '/admin/categorias']);
    expect(lines).toEqual([]);
    expect(nextRequest.cookieWrites).toEqual([]);
  });

  it('answers a name or group refusal with no revalidation, no log and nothing written', async () => {
    const { feedId, root } = await world();
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    const lines = capture();

    const states = [
      await createCategoryAndAssignAction(IDLE, categoryForm({ feedId, feedCategory: CAT, name: '', groupId: root.id })),
      await createCategoryAndAssignAction(IDLE, categoryForm({ feedId, feedCategory: CAT, name: NEW_NAME, groupId: '' })),
      await createCategoryAndAssignAction(IDLE, categoryForm({ feedId, feedCategory: CAT, name: 'Aceite de motor', groupId: root.id })),
    ];

    expect(states.map((state) => (state.status === 'refused_new' ? state.reason : state.status))).toEqual([
      'name_required',
      'group_required',
      'name_taken',
    ]);
    expect(await snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(lines).toEqual([]);
  });

  it('ignores a crafted address, position, parent, target and any other column (AC 3, 10; D-10)', async () => {
    const { feedId, root, aceite, product } = await world();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    const before = await rowsApartFromCategory();
    const lastBefore = (await childSlugs(root.slug)).at(-1);
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const state = await createCategoryAndAssignAction(
      IDLE,
      categoryForm({
        feedId,
        feedCategory: CAT,
        name: NEW_NAME,
        groupId: root.id,
        slug: 'otra-direccion',
        position: 0,
        parentId: group.id,
        parent_id: group.id,
        target: aceite.id,
        categoryId: aceite.id,
        isHidden: 'true',
        is_hidden: 'true',
        isApproved: 'true',
        id: aceite.id,
        intent: 'remove',
      }),
    );

    expect(state).toMatchObject({ status: 'created', category: { slug: 'pastillas-de-freno', groupId: root.id } });
    const created = await rowOf('pastillas-de-freno');
    expect(await rowOf('otra-direccion')).toBeUndefined();
    expect(created).toMatchObject({ name: NEW_NAME, parentId: root.id });
    // Last in the chosen group, after what was last before.
    expect((await childSlugs(root.slug)).slice(-2)).toEqual([lastBefore, 'pastillas-de-freno']);
    expect(await childSlugs('frenos')).toEqual([]);
    expect(await allRecords()).toMatchObject([{ feedId, feedCategory: CAT, categoryId: created.id }]);
    expect((await categoryBySlug())[product.slug]).toBe(created.id);
    expect(await rowsApartFromCategory()).toEqual(before);
  });

  it('a failing mapping record write keeps nothing: no category, no record, no product moved (AC 19 to 21, ruling 4)', async () => {
    const { feedId, root, aceite } = await world();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    // Start mapped, so the record write is an upsert's update path and a product could move.
    await assignCategoryAction(IDLE, categoryForm({ feedId, feedCategory: CAT, target: aceite.id }));
    const before = await snapshot();
    const lines = capture();
    vi.mocked(revalidatePath).mockClear();
    const needles = await addressNeedles(feedId);

    const state = await withFailingMappingWrites(() =>
      createCategoryAndAssignAction(IDLE, categoryForm({ feedId, feedCategory: CAT, name: NEW_NAME, groupId: root.id })),
    );

    expectNoNeedle(JSON.stringify(state), needles);
    expectNoNeedle(lines.join('\n'), needles);
    expect(state).toEqual({ status: 'failed', feedId, feedCategory: CAT });
    expect(JSON.stringify(state)).not.toMatch(/KEY|apikey|boom|feeds\.example|Pastillas/);
    expect(lines).toEqual(['admin-categories: failed (P0001)']);
    expect(await snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('refuses the group a category was just created in, and accepts the new category, as a target of assign (AC 33)', async () => {
    const { feedId, root } = await world();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    const other = await aFeed();
    const otherProduct = await productIn(other.feedId, 'Discos de freno');
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });
    const created = await createCategoryAndAssignAction(
      IDLE,
      categoryForm({ feedId, feedCategory: CAT, name: NEW_NAME, groupId: group.id }),
    );
    if (created.status !== 'created') throw new Error('setup');
    const before = await snapshot();

    for (const target of [group.id, root.id]) {
      const refused = await assignCategoryAction(IDLE, categoryForm({ feedId: other.feedId, feedCategory: 'Discos de freno', target }));
      expect(refused, String(target)).toMatchObject({ status: 'refused', reason: 'target_invalid' });
    }
    expect(await snapshot()).toEqual(before);

    const accepted = await assignCategoryAction(
      IDLE,
      categoryForm({ feedId: other.feedId, feedCategory: 'Discos de freno', target: created.category.id }),
    );
    expect(accepted).toMatchObject({ status: 'saved', stored: { kind: 'mapped', targetId: created.category.id, targetName: NEW_NAME } });
    expect((await categoryBySlug())[otherProduct.slug]).toBe(created.category.id);
  });

  it('a group removed on the category list after the page was read is refused as gone, nothing written (AC 5)', async () => {
    const { feedId } = await world();
    const group = await createGroup(categoryForm({ name: 'Frenos' }));
    if (group.status !== 'created') throw new Error('setup');
    expect(await removeNode(categoryForm({ id: group.id }))).toMatchObject({ status: 'removed' });
    const before = await snapshot();
    startAdminRequest({ cookie: (await signedIn()).cookie, origin: SITE_ORIGIN });

    const state = await createCategoryAndAssignAction(
      IDLE,
      categoryForm({ feedId, feedCategory: CAT, name: NEW_NAME, groupId: group.id }),
    );

    expect(state).toMatchObject({ status: 'refused_new', reason: 'group_gone', typedGroupId: String(group.id) });
    expect(await snapshot()).toEqual(before);
  });
});
