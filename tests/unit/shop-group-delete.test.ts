import { NextIntlClientProvider } from 'next-intl';
import { createElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FeedDeleteState } from '@/app/admin/(shell)/tiendas/actions';
import { FeedDeleteResultLine } from '@/components/admin/FeedDeleteResultLine';
import { ShopGroup, type FeedDeleteText, type ShopGroupView } from '@/components/admin/ShopGroup';
import { isNextRedirect, type FeedDeleteView, type SourceRowDelete } from '@/components/admin/SourceRow';

import messages from '../../messages/es-ES.json';

// US-3.9 (T3.9.3): what the shop box does with the delete state it holds (D6, D8), and the line it draws for a
// done delete (S1, S2). The unit project has no DOM, so ShopGroup's three hooks are replaced and the component
// function is called: `useActionState` hands back the state a case sets and records the action it was given (the
// shop's own first, the delete's second), so the guarded delete action can be called as the form would call it.
// The line is rendered for real, under the same provider the page wraps the list in.

const hoisted = vi.hoisted(() => ({
  states: {} as Record<number, unknown>,
  actions: [] as ((previous: unknown, form: FormData) => Promise<unknown>)[],
  pending: false,
}));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useActionState: (action: (previous: unknown, form: FormData) => Promise<unknown>, initial: unknown) => {
    const index = hoisted.actions.push(action) - 1;
    return [index in hoisted.states ? hoisted.states[index] : initial, vi.fn(), index === 1 && hoisted.pending];
  },
  useRef: () => ({ current: null }),
  useEffect: () => undefined,
}));

beforeEach(() => {
  hoisted.states = {};
  hoisted.actions = [];
  hoisted.pending = false;
});

const copy = messages.Admin.Sources;
const TEXT: FeedDeleteText = {
  gone: copy.deleteGone,
  refusedTitle: copy.deleteRefusedTitle,
  refusedApproved: copy.deleteRefusedApproved,
  refusedDemo: copy.deleteRefusedDemo,
  refusedClicks: copy.deleteRefusedClicks,
  failedTitle: copy.deleteFailedTitle,
  failedBody: copy.deleteFailedBody,
};

const LABELS = {
  tagApproved: 'a',
  tagNotApproved: 'n',
  tagPaused: null,
  approve: 'ap',
  approving: 'ap…',
  approveName: 'apn',
  disable: 'd',
  disableName: 'dn',
  confirmTitle: 'ct',
  confirmBody: 'cb',
  confirmYes: 'cy',
  confirmYesPending: 'cy…',
  cancel: 'c',
  doneApproved: 'da',
  doneDisabled: 'dd',
  doneApprovedPaused: null,
  errorTitle: 'et',
  errorBody: 'eb',
};
const EXTRAS = { demo: false, demoLabel: 'Demo', valueLine: { label: 'v', value: 'x' }, links: [] };
const VIEW: FeedDeleteView = {
  kind: 'control',
  label: 'Eliminar feed',
  ariaLabel: 'Eliminar feed',
  confirmTitle: 't',
  confirmBody: 'b',
  confirmYes: 'y',
  confirmYesPending: 'y…',
  cancel: 'c',
};

function shopView(feedIds: number[]): ShopGroupView {
  return {
    id: 1,
    title: 'Tienda',
    meta: 'm',
    note: null,
    approved: true,
    labels: LABELS,
    extras: EXTRAS,
    noFeeds: 'Sin feeds',
    deleteText: TEXT,
    feeds: feedIds.map((id) => ({
      id,
      title: `Feed ${id}`,
      meta: 'm',
      note: null,
      approved: false,
      paused: false,
      labels: LABELS,
      extras: EXTRAS,
      deletion: VIEW,
    })),
  };
}

const action = vi.fn(async (previous: FeedDeleteState) => previous);

/** Calls the shop box with the delete state given (the shop's own state is idle) and returns its element tree. */
function box(o: { state?: FeedDeleteState; feeds?: number[]; deleteAction?: typeof action }) {
  if (o.state) hoisted.states[1] = o.state;
  const tree = ShopGroup({
    shop: shopView(o.feeds ?? [10, 11]),
    shopAction: vi.fn(),
    feedAction: vi.fn(),
    deleteAction: o.deleteAction ?? action,
  });
  return tree;
}

function elementsOf(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elementsOf);
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<Record<string, unknown>>;
  return [element, ...elementsOf(element.props.children as ReactNode)];
}

/** The `deletion` prop each feed row got, by feed id. */
function deletionsOf(tree: ReactNode): Map<number, SourceRowDelete> {
  return new Map(
    elementsOf(tree)
      .filter((element) => 'deletion' in element.props && 'feed' in element.props)
      .map((element) => [(element.props.feed as { id: number }).id, element.props.deletion as SourceRowDelete] as const),
  );
}

const lineOf = (tree: ReactNode) => elementsOf(tree).find((element) => element.type === FeedDeleteResultLine);

describe('the shop box shows what its delete state says, where it says it (S1 to S6, R6 to R9)', () => {
  it('idle: no line and no row answer, and the rows hold the one state and the pending flag', () => {
    hoisted.pending = true;
    const tree = box({ state: { status: 'idle' } });

    expect(lineOf(tree)).toBeUndefined();
    const rows = deletionsOf(tree);
    expect([...rows.keys()]).toEqual([10, 11]);
    for (const row of rows.values()) {
      expect(row.answer).toBeNull();
      expect(row.pending).toBe(true);
    }
    expect(rows.get(10)?.version).toBe(rows.get(11)?.version);
  });

  it('a done delete is the box line with the ids and counts, even though its row is not in the list any more (S1)', () => {
    const state: FeedDeleteState = { status: 'deleted', feedId: 99, offers: 3, mappings: 2, fitments: 1 };
    const tree = box({ state, feeds: [10] });

    expect(lineOf(tree)?.props.result).toEqual(state);
    expect(deletionsOf(tree).get(10)?.answer).toBeNull();
  });

  it('a feed that no longer existed is the box line with its finished sentence (S3)', () => {
    const tree = box({ state: { status: 'refused', feedId: 10, reason: 'gone' } });

    expect(lineOf(tree)?.props.result).toEqual({ status: 'gone', text: copy.deleteGone });
    for (const row of deletionsOf(tree).values()) expect(row.answer).toBeNull();
  });

  it.each([
    ['approved', copy.deleteRefusedApproved],
    ['demo', copy.deleteRefusedDemo],
    ['clicks', copy.deleteRefusedClicks],
  ] as const)('a refusal as %s is the answer of that feed row only, with its own words, and no box line (R6 to R8)', (reason, message) => {
    const tree = box({ state: { status: 'refused', feedId: 11, reason } });

    expect(lineOf(tree)).toBeUndefined();
    const rows = deletionsOf(tree);
    expect(rows.get(11)?.answer).toMatchObject({ title: copy.deleteRefusedTitle, message });
    expect(rows.get(10)?.answer).toBeNull();
  });

  it('a failure is the answer of the row it names, with the failed words, and no box line (R9)', () => {
    const tree = box({ state: { status: 'failed', feedId: 10 } });

    expect(lineOf(tree)).toBeUndefined();
    const rows = deletionsOf(tree);
    expect(rows.get(10)?.answer).toMatchObject({ title: copy.deleteFailedTitle, message: copy.deleteFailedBody });
    expect(rows.get(11)?.answer).toBeNull();
  });

  it('a failure that names no feed is shown on no row: the guarded action always names one', () => {
    const tree = box({ state: { status: 'failed', feedId: null } });
    for (const row of deletionsOf(tree).values()) expect(row.answer).toBeNull();
    expect(lineOf(tree)).toBeUndefined();
  });

  it('each new state is a new identity for the rows: a panel opened before it is closed by it', () => {
    const first = deletionsOf(box({ state: { status: 'failed', feedId: 10 } })).get(10)?.version;
    hoisted.actions = [];
    const second = deletionsOf(box({ state: { status: 'failed', feedId: 10 } })).get(10)?.version;
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
  });
});

describe('the guarded delete action: no failure reaches the error boundary, and the sign-in redirect still navigates (D8)', () => {
  function form(fields: Record<string, string>): FormData {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return data;
  }
  const IDLE: FeedDeleteState = { status: 'idle' };

  /** The guarded action ShopGroup binds, built over `deleteAction`. */
  function guarded(deleteAction: typeof action) {
    box({ deleteAction });
    return hoisted.actions[1];
  }

  it('passes a result through', async () => {
    const result: FeedDeleteState = { status: 'deleted', feedId: 10, offers: 1, mappings: 0, fitments: 0 };
    expect(await guarded(vi.fn(async () => result))(IDLE, form({ id: '10' }))).toBe(result);
  });

  it('a failure with no feed is attributed to the row whose form was submitted, read from its id (D8)', async () => {
    const answer = await guarded(vi.fn(async () => ({ status: 'failed', feedId: null }) as FeedDeleteState))(IDLE, form({ id: '11' }));
    expect(answer).toEqual({ status: 'failed', feedId: 11 });
  });

  it('a failure that names its feed keeps it', async () => {
    const answer = await guarded(vi.fn(async () => ({ status: 'failed', feedId: 10 }) as FeedDeleteState))(IDLE, form({ id: '11' }));
    expect(answer).toEqual({ status: 'failed', feedId: 10 });
  });

  it('a transport failure (a 500, a dropped connection) becomes a failure of the submitted row', async () => {
    const answer = await guarded(vi.fn(async () => { throw new Error('Failed to fetch'); }))(IDLE, form({ id: '10' }));
    expect(answer).toEqual({ status: 'failed', feedId: 10 });
  });

  it.each(['', 'abc', '0', '-4', '1.5'])('a submission with the id %j and a transport failure is a failure naming no row', async (id) => {
    const answer = await guarded(vi.fn(async () => { throw new Error('boom'); }))(IDLE, form({ id }));
    expect(answer).toEqual({ status: 'failed', feedId: null });
  });

  it('Next\'s own redirect (a session that has ended) is thrown on, so the browser still goes to sign-in', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/admin/acceso?aviso=sesion;307;' });
    await expect(guarded(vi.fn(async () => { throw redirect; }))(IDLE, form({ id: '10' }))).rejects.toBe(redirect);
  });

  it('an answer that is not an object leaves the state as it was', async () => {
    const previous: FeedDeleteState = { status: 'failed', feedId: 10 };
    expect(await guarded(vi.fn(async () => undefined as never))(previous, form({ id: '10' }))).toBe(previous);
  });

  it('isNextRedirect knows a redirect by its digest and nothing else', () => {
    expect(isNextRedirect({ digest: 'NEXT_REDIRECT;push;/x;307;' })).toBe(true);
    expect(isNextRedirect({ digest: 'NEXT_NOT_FOUND' })).toBe(false);
    expect(isNextRedirect(new Error('NEXT_REDIRECT'))).toBe(false);
    expect(isNextRedirect(null)).toBe(false);
    expect(isNextRedirect(undefined)).toBe(false);
    expect(isNextRedirect('NEXT_REDIRECT')).toBe(false);
  });
});

describe('the shop box line of a done delete (S1, S2, AC 27)', () => {
  function line(result: Parameters<typeof FeedDeleteResultLine>[0]['result']): string {
    return renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: 'es-ES', messages: { Admin: { Sources: { doneFeedDeleted: copy.doneFeedDeleted } } } } as unknown as ComponentProps<
          typeof NextIntlClientProvider
        >,
        createElement(FeedDeleteResultLine, { result }),
      ),
    );
  }
  const text = (markup: string) => markup.replace(/<[^>]*>/g, '');

  it('zero of everything reads each count in words, never blank (S2)', () => {
    expect(text(line({ status: 'deleted', feedId: 12, offers: 0, mappings: 0, fitments: 0 }))).toBe(
      'Feed 12 eliminado. Se han quitado 0 ofertas, 0 asignaciones de categoría y 0 registros de compatibilidad con vehículos.',
    );
  });

  it('one of each uses the singular of each kind, and many the plural (S1)', () => {
    expect(text(line({ status: 'deleted', feedId: 3, offers: 1, mappings: 1, fitments: 1 }))).toBe(
      'Feed 3 eliminado. Se han quitado 1 oferta, 1 asignación de categoría y 1 registro de compatibilidad con vehículos.',
    );
    expect(text(line({ status: 'deleted', feedId: 3, offers: 4, mappings: 2, fitments: 7 }))).toBe(
      'Feed 3 eliminado. Se han quitado 4 ofertas, 2 asignaciones de categoría y 7 registros de compatibilidad con vehículos.',
    );
  });

  it('a count of four digits carries its thousands separator', () => {
    const out = text(line({ status: 'deleted', feedId: 3, offers: 1234, mappings: 1000, fitments: 999 }));
    expect(out).toContain('1.234 ofertas');
    expect(out).toContain('1.000 asignaciones');
    expect(out).toContain('999 registros');
    expect(out).not.toMatch(/(^|\D)(1234|1000)(\D|$)/);
  });

  it('is a status region that takes focus by script and not by Tab, and names no shop and no address', () => {
    const markup = line({ status: 'deleted', feedId: 3, offers: 1, mappings: 0, fitments: 0 });
    expect(markup).toContain('role="status"');
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain('data-testid="shop-delete-result"');
    expect(markup).not.toMatch(/https?:|\.csv|Tienda/);
  });

  it('the gone line is the finished sentence it was given, whatever the provider holds', () => {
    const markup = line({ status: 'gone', text: copy.deleteGone });
    expect(text(markup)).toBe(copy.deleteGone);
    expect(markup).toContain('role="status"');
  });
});
