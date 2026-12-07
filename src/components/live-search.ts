// The request rules of the home search panel (S19.4, 04-design § Client, § Privacy). No React and no
// DOM; the clock and the request come in as dependencies, so the rules run in a test with no real
// wait. This file holds the panel's one fetch( (the seams pin allows it here and in the importer),
// and it names no absolute address: it reaches only the relative endpoint the page passes.
//
// Nothing about the visitor or the car is sent: the request carries the cleaned term as `q` and
// nothing else, with no credentials and no referrer (the home's address can hold `coche`). The term
// is written to no storage, cookie, address or history entry.

import type { SearchPanelAnswer } from '@/server/catalogue/search-panel';
import { withCar } from '@/server/catalogue/paths';
import { parseSearchTerm } from '@/server/catalogue/search-query';

/** Fewest code points of the cleaned term before the panel asks (S19.4 D-3, Q-9). */
export const LIVE_SEARCH_MIN_LENGTH = 2;
/** The wait after the last input before a request (D-2). */
export const LIVE_SEARCH_WAIT_MS = 200;
/** A request with no answer after this long counts as failed (D-5). */
export const LIVE_SEARCH_TIMEOUT_MS = 5000;

/** The one request: the url carries `q` only. No car argument exists. */
export function panelRequest(endpoint: string, term: string): { url: string; init: RequestInit } {
  return {
    url: `${endpoint}?${new URLSearchParams({ q: term })}`,
    init: { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' },
  };
}

/** A row's address: `coche` once and last with a car, none without (AC 39). */
export function rowHref(path: string, car: string | null): string {
  return withCar(path, car);
}

function isAnswer(value: unknown): value is SearchPanelAnswer {
  if (typeof value !== 'object' || value === null) return false;
  const answer = value as Record<string, unknown>;
  return (
    typeof answer.term === 'string' &&
    typeof answer.summary === 'string' &&
    Array.isArray(answer.categories) &&
    Array.isArray(answer.products)
  );
}

/** The real request: a 200 with an answer gives it; anything else throws. */
export async function fetchPanelAnswer(endpoint: string, term: string, signal: AbortSignal): Promise<SearchPanelAnswer> {
  const { url, init } = panelRequest(endpoint, term);
  const response = await fetch(url, { ...init, signal });
  if (response.status !== 200) throw new Error(`panel: status ${response.status}`);
  const body: unknown = await response.json();
  if (!isAnswer(body)) throw new Error('panel: not an answer');
  return body;
}

/** What the panel draws: nothing, an answer (rows, or the no-match line when both lists are empty), or the failure line. */
export type LiveView =
  | { kind: 'closed' }
  | { kind: 'answer'; answer: SearchPanelAnswer; busy: boolean }
  | { kind: 'failed'; busy: boolean };

export type LiveSearchDeps = {
  fetchAnswer: (term: string, signal: AbortSignal) => Promise<SearchPanelAnswer>;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  onView: (view: LiveView) => void;
};

export type LiveSearch = { input(text: string): void; focus(): void; blur(): void; dispose(): void };

const codePoints = (text: string) => Array.from(text).length;

/**
 * The panel's request rules (ACs 17, 18, 21 to 26). The sequence number is the authority: an
 * answer or a failure is applied only when it belongs to the latest request and the field has
 * focus; otherwise an answer is only held. Aborting an older request only saves work, and an
 * abort that is not the timeout is never a failure.
 */
export function createLiveSearch(deps: LiveSearchDeps): LiveSearch {
  let focused = false;
  let term = '';
  let held: { term: string; answer: SearchPanelAnswer } | null = null;
  let seq = 0;
  let waitTimer: unknown = null;
  let timeoutTimer: unknown = null;
  let controller: AbortController | null = null;
  let busy = false;
  let view: LiveView = { kind: 'closed' };

  const show = (next: LiveView) => {
    view = next;
    deps.onView(next);
  };

  const clearWait = () => {
    if (waitTimer !== null) deps.clearTimer(waitTimer);
    waitTimer = null;
  };

  /** Drops the request in flight, if any: its answer, when it comes, belongs to an older sequence. */
  const dropRequest = () => {
    if (timeoutTimer !== null) deps.clearTimer(timeoutTimer);
    timeoutTimer = null;
    controller?.abort();
    controller = null;
    busy = false;
    seq += 1;
  };

  const ask = () => {
    waitTimer = null;
    dropRequest();
    const mine = seq;
    const asked = term;
    const abort = new AbortController();
    controller = abort;
    busy = true;
    let timedOut = false;
    timeoutTimer = deps.setTimer(() => {
      timedOut = true;
      timeoutTimer = null;
      abort.abort();
    }, LIVE_SEARCH_TIMEOUT_MS);
    // An open view stays as it is, marked busy, until the answer replaces it in one step (AC 25).
    if (focused && view.kind !== 'closed') show({ ...view, busy: true });

    const finish = () => {
      if (timeoutTimer !== null) deps.clearTimer(timeoutTimer);
      timeoutTimer = null;
      controller = null;
      busy = false;
    };
    deps.fetchAnswer(asked, abort.signal).then(
      (answer) => {
        if (mine !== seq) return;
        finish();
        held = { term: asked, answer };
        if (focused && term === asked) show({ kind: 'answer', answer, busy: false });
      },
      (error: unknown) => {
        if (mine !== seq) return;
        finish();
        const aborted = typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
        if (aborted && !timedOut) return;
        // As an answer is: a failure is drawn only for the text still in the field (CR-2).
        if (focused && term === asked) show({ kind: 'failed', busy: false });
      },
    );
  };

  return {
    input(text: string) {
      term = parseSearchTerm(text);
      clearWait();
      if (codePoints(term) < LIVE_SEARCH_MIN_LENGTH) {
        dropRequest();
        show({ kind: 'closed' });
        return;
      }
      if (held !== null && held.term === term) {
        dropRequest();
        if (focused) show({ kind: 'answer', answer: held.answer, busy: false });
        return;
      }
      waitTimer = deps.setTimer(ask, LIVE_SEARCH_WAIT_MS);
    },
    focus() {
      focused = true;
      if (held !== null && held.term === term && codePoints(term) >= LIVE_SEARCH_MIN_LENGTH) {
        show({ kind: 'answer', answer: held.answer, busy });
      }
    },
    blur() {
      focused = false;
      show({ kind: 'closed' });
    },
    dispose() {
      clearWait();
      dropRequest();
    },
  };
}
