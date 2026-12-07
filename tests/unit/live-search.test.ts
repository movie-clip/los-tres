import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createLiveSearch,
  fetchPanelAnswer,
  LIVE_SEARCH_MIN_LENGTH,
  LIVE_SEARCH_TIMEOUT_MS,
  LIVE_SEARCH_WAIT_MS,
  panelRequest,
  rowHref,
  type LiveView,
} from '@/components/live-search';
import type { SearchPanelAnswer } from '@/server/catalogue/search-panel';

// S19.4 T10 and T11 (04-design § Client, § Privacy; ACs 17, 18, 21-24, 26, 39, 40): the request rules of the
// home search panel, driven by a manual timer and deferred answers, so no test waits for real time (0006).

const ENDPOINT = '/api/buscar';

const answerFor = (term: string, rows = 1): SearchPanelAnswer => ({
  term,
  summary: rows === 0 ? `Nada para “${term}”.` : `${rows} resultado`,
  categories: [],
  products: Array.from({ length: rows }, (_, i) => ({
    path: `/producto/p-${term}-${i}`,
    title: `Producto ${term} ${i}`,
    categorySlug: 'aceite-de-motor',
    shopCount: 1,
    bestShopName: 'Tienda Uno',
    metaText: '1 tienda · Tienda Uno',
    lowestPriceCents: 1250,
    priceText: '12,50 €',
  })),
});

type Pending = { term: string; signal: AbortSignal; resolve: (answer: SearchPanelAnswer) => void; reject: (error: unknown) => void };

function harness() {
  const timers = new Map<number, { run: () => void; ms: number }>();
  let next = 1;
  const requests: Pending[] = [];
  const views: LiveView[] = [];
  const live = createLiveSearch({
    fetchAnswer: (term, signal) =>
      new Promise<SearchPanelAnswer>((resolve, reject) => {
        requests.push({ term, signal, resolve, reject });
      }),
    setTimer: (run, ms) => {
      const handle = next++;
      timers.set(handle, { run, ms });
      return handle;
    },
    clearTimer: (handle) => {
      timers.delete(handle as number);
    },
    onView: (view) => views.push(view),
  });
  /** Fires every pending timer of this length, as the clock would after that wait. */
  const elapse = (ms: number) => {
    for (const [handle, timer] of [...timers]) {
      if (timer.ms === ms) {
        timers.delete(handle);
        timer.run();
      }
    }
  };
  const last = () => views.at(-1);
  return { live, requests, views, elapse, last, timers };
}

/** Lets the promise reactions of a settled answer run. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('createLiveSearch: the minimum and the wait (ACs 21, 22)', () => {
  it('asks nothing and stays closed for one character', () => {
    const h = harness();
    h.live.focus();
    h.live.input('a');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests).toHaveLength(0);
    expect(h.last()).toEqual({ kind: 'closed' });
    expect(LIVE_SEARCH_MIN_LENGTH).toBe(2);
  });

  it('counts the cleaned term: spaces around one character do not reach the minimum', () => {
    const h = harness();
    h.live.focus();
    h.live.input('  a  ');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests).toHaveLength(0);
  });

  it('sends one request, for the last text, after the wait following the last input', () => {
    const h = harness();
    h.live.focus();
    for (const text of ['ac', 'ace', 'acei', 'aceite']) h.live.input(text);
    expect(h.requests).toHaveLength(0);
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests.map((r) => r.term)).toEqual(['aceite']);
  });

  it('sends the cleaned term', () => {
    const h = harness();
    h.live.focus();
    h.live.input('  aceite \u0000  5w ');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests.map((r) => r.term)).toEqual(['aceite 5w']);
  });

  it('draws nothing while the first answer is awaited, then the answer', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.views.filter((v) => v.kind !== 'closed')).toHaveLength(0);
    const answer = answerFor('aceite');
    h.requests[0].resolve(answer);
    await settle();
    expect(h.last()).toEqual({ kind: 'answer', answer, busy: false });
  });

  it('keeps an open panel as it is while a newer answer is awaited, marked busy, then replaces it', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('ac');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    const first = answerFor('ac');
    h.requests[0].resolve(first);
    await settle();
    h.live.input('ace');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.last()).toEqual({ kind: 'answer', answer: first, busy: true });
    const second = answerFor('ace', 2);
    h.requests[1].resolve(second);
    await settle();
    expect(h.last()).toEqual({ kind: 'answer', answer: second, busy: false });
  });
});

describe('createLiveSearch: stale answers (ACs 23, 24)', () => {
  it('shows the answer to the last text when two answers arrive out of order', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('ac');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests.map((r) => r.term)).toEqual(['ac', 'aceite']);
    const newer = answerFor('aceite');
    h.requests[1].resolve(newer);
    await settle();
    h.requests[0].resolve(answerFor('ac', 3));
    await settle();
    expect(h.last()).toEqual({ kind: 'answer', answer: newer, busy: false });
  });

  it('aborts the older request when a newer one starts, and the abort is never a failure', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('ac');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests[0].signal.aborted).toBe(true);
    h.requests[0].reject(new DOMException('aborted', 'AbortError'));
    await settle();
    expect(h.views.some((v) => v.kind === 'failed')).toBe(false);
  });

  it('closes at once when the text is cleared, and an answer in flight never opens it later', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.live.input('');
    expect(h.last()).toEqual({ kind: 'closed' });
    expect(h.requests[0].signal.aborted).toBe(true);
    h.requests[0].resolve(answerFor('aceite'));
    await settle();
    expect(h.last()).toEqual({ kind: 'closed' });
  });

  it('closes when the text is shortened below the minimum, and drops the pending wait', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('ac');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.requests[0].resolve(answerFor('ac'));
    await settle();
    h.live.input('ace');
    h.live.input('a');
    expect(h.last()).toEqual({ kind: 'closed' });
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests).toHaveLength(1);
  });
});

describe('createLiveSearch: focus (AC 26)', () => {
  it('closes on blur and reopens on focus with the held answer, with no new request', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    const answer = answerFor('aceite');
    h.requests[0].resolve(answer);
    await settle();
    h.live.blur();
    expect(h.last()).toEqual({ kind: 'closed' });
    h.live.focus();
    expect(h.last()).toEqual({ kind: 'answer', answer, busy: false });
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests).toHaveLength(1);
  });

  it('holds an answer that arrives while the field is not focused, and does not draw it', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.live.blur();
    const answer = answerFor('aceite');
    h.requests[0].resolve(answer);
    await settle();
    expect(h.last()).toEqual({ kind: 'closed' });
    h.live.focus();
    expect(h.last()).toEqual({ kind: 'answer', answer, busy: false });
  });

  it('shows the held answer again with no request when the text returns to its term', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    const answer = answerFor('aceite');
    h.requests[0].resolve(answer);
    await settle();
    h.live.input('aceite5');
    h.live.input('aceite');
    expect(h.last()).toEqual({ kind: 'answer', answer, busy: false });
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests).toHaveLength(1);
  });
});

describe('createLiveSearch: no match and failure (ACs 17, 18)', () => {
  it('draws no failure for a text that is no longer in the field, and then the newer answer (CR-2)', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('ac');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.live.input('ace');
    h.requests[0].reject(new Error('panel: status 503'));
    await settle();
    expect(h.views.some((v) => v.kind === 'failed')).toBe(false);
    h.elapse(LIVE_SEARCH_WAIT_MS);
    const newer = answerFor('ace');
    h.requests[1].resolve(newer);
    await settle();
    expect(h.last()).toEqual({ kind: 'answer', answer: newer, busy: false });
  });

  it('gives an answer view for an empty answer, which the field draws as the no-match line', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('xyz');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    const empty = answerFor('xyz', 0);
    h.requests[0].resolve(empty);
    await settle();
    expect(h.last()).toEqual({ kind: 'answer', answer: empty, busy: false });
  });

  it('fails on a rejected request (network error, non-200, bad JSON), and the next input asks again', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.requests[0].reject(new Error('panel: status 503'));
    await settle();
    expect(h.last()).toEqual({ kind: 'failed', busy: false });
    h.live.input('aceite 5');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    expect(h.requests).toHaveLength(2);
  });

  it('fails when the answer does not come within the timeout, and aborts the request', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.elapse(LIVE_SEARCH_TIMEOUT_MS);
    expect(h.requests[0].signal.aborted).toBe(true);
    h.requests[0].reject(new DOMException('aborted', 'AbortError'));
    await settle();
    expect(h.last()).toEqual({ kind: 'failed', busy: false });
    expect(LIVE_SEARCH_TIMEOUT_MS).toBe(5000);
  });

  it('clears the timeout once the answer comes', async () => {
    const h = harness();
    h.live.focus();
    h.live.input('aceite');
    h.elapse(LIVE_SEARCH_WAIT_MS);
    h.requests[0].resolve(answerFor('aceite'));
    await settle();
    expect(h.timers.size).toBe(0);
  });
});

describe('panelRequest and rowHref: the car stays off the server and on the rows (T11, ACs 39, 40)', () => {
  it('carries q only, credentials omitted, no referrer, no store, no header and no body', () => {
    const { url, init } = panelRequest(ENDPOINT, 'aceite 5w-30');
    const parsed = new URL(url, 'http://ejemplo.invalid');
    expect(parsed.pathname).toBe(ENDPOINT);
    expect([...parsed.searchParams.keys()]).toEqual(['q']);
    expect(parsed.searchParams.get('q')).toBe('aceite 5w-30');
    expect(init).toEqual({ credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
  });

  it('adds coche once and last with a car, and none without', () => {
    expect(rowHref('/producto/castrol-5w-30', null)).toBe('/producto/castrol-5w-30');
    expect(rowHref('/categoria/aceite-de-motor', 'seat-leon-iii')).toBe('/categoria/aceite-de-motor?coche=seat-leon-iii');
  });
});

describe('fetchPanelAnswer: the one request', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the panel request and returns the JSON of a 200', async () => {
    const answer = answerFor('aceite');
    const fetchSpy = vi.fn(async () => Response.json(answer));
    vi.stubGlobal('fetch', fetchSpy);
    const signal = new AbortController().signal;
    await expect(fetchPanelAnswer(ENDPOINT, 'aceite', signal)).resolves.toEqual(answer);
    expect(fetchSpy).toHaveBeenCalledWith('/api/buscar?q=aceite', {
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
    });
  });

  it('rejects on a status other than 200', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    await expect(fetchPanelAnswer(ENDPOINT, 'aceite', new AbortController().signal)).rejects.toThrow();
  });

  it('rejects on a body that is not JSON or not an answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200 })));
    await expect(fetchPanelAnswer(ENDPOINT, 'aceite', new AbortController().signal)).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ term: 'aceite' })));
    await expect(fetchPanelAnswer(ENDPOINT, 'aceite', new AbortController().signal)).rejects.toThrow();
  });
});
