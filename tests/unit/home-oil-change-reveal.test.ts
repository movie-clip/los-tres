import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CategorySortScroll } from '@/components/CategorySortScroll';
import { HomeOilChangeReveal } from '@/components/HomeOilChangeReveal';

// The oil-change row's one listener (S19.8 CR-1, #669): `revealInRow` has its own cases in home-components.test.ts;
// these are the effect around it, run by real React. The component draws nothing, so a small stand-in for the document
// is enough: no DOM package and no React mock. The row keeps its listeners in a Set, so removing a different function
// removes nothing, and a focus event is delivered to whatever is attached at that moment.
const ROW_ID = 'oil-change-row';

/** The numbers of home-components.test.ts: the row's box is 7 to 383, a link at 236 to 398 sticks out by 23 past the clearance. */
const ROW_BOX = { left: 7, right: 383 };
const LINK_BOX = { left: 236, right: 398 };
const SCROLL_FROM = 100;
const SCROLL_TO = 123;

class FakeElement {
  readonly box: { left: number; right: number };

  constructor(box: { left: number; right: number }) {
    this.box = box;
  }

  matches(selector: string): boolean {
    return selector === ':focus-visible';
  }

  getBoundingClientRect() {
    return this.box;
  }
}

type FocusInListener = (event: { target: unknown }) => void;

function makeRow() {
  const listeners = new Set<FocusInListener>();
  return {
    scrollLeft: SCROLL_FROM,
    scrollWidth: 0,
    clientWidth: 0,
    listeners,
    /** No sort is chosen beyond the first in these cases, so the load scroll leaves the row where it is. */
    querySelector: () => null,
    getBoundingClientRect: () => ROW_BOX,
    addEventListener(type: string, listener: FocusInListener) {
      if (type === 'focusin') listeners.add(listener);
    },
    removeEventListener(type: string, listener: FocusInListener) {
      if (type === 'focusin') listeners.delete(listener);
    },
    /** What the browser does when a link takes the keyboard focus: tell whoever is listening. */
    focusIn(target: unknown) {
      for (const listener of [...listeners]) listener({ target });
    },
  };
}

let row: ReturnType<typeof makeRow>;
let link: FakeElement;
let root: Root | null;
/** What document.getElementById finds, by id. */
let elements: Map<string, unknown>;

beforeEach(() => {
  row = makeRow();
  link = new FakeElement(LINK_BOX);
  elements = new Map<string, unknown>([[ROW_ID, row]]);
  const doc = {
    nodeType: 9,
    activeElement: null,
    defaultView: undefined as unknown,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getElementById: (id: string) => elements.get(id) ?? null,
  };
  const container = {
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: doc,
    textContent: '',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const win = { document: doc, HTMLIFrameElement: class {} };
  doc.defaultView = win;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('Element', FakeElement);
  root = createRoot(container as unknown as HTMLElement);
});

afterEach(() => {
  if (root !== null) {
    const open = root;
    act(() => open.unmount());
  }
  vi.unstubAllGlobals();
});


describe('HomeOilChangeReveal (#669): the row listener is attached while mounted and removed after', () => {
  const mount = () =>
    act(() => {
      root?.render(createElement(HomeOilChangeReveal, { rowId: ROW_ID }));
    });

  const unmount = () =>
    act(() => {
      root?.unmount();
      root = null;
    });

  it('scrolls the row to a link focused by keyboard while it is mounted', () => {
    mount();
    row.focusIn(link);
    expect(row.scrollLeft).toBe(SCROLL_TO);
  });

  it('no longer scrolls the row after it unmounts', () => {
    mount();
    // Attached first, or this case would pass on a component that never listens.
    row.focusIn(link);
    expect(row.scrollLeft).toBe(SCROLL_TO);

    row.scrollLeft = SCROLL_FROM;
    unmount();
    row.focusIn(link);
    expect(row.scrollLeft).toBe(SCROLL_FROM);
  });
});

// US-17.9 point 2 (T17.9.1): below 40rem the sorts scroll in their own window beside the pinned "Filtros" button. A sort
// that takes the keyboard focus while it sticks out of that window scrolls the window, by revealInRow's rule (its cases
// are in home-components.test.ts), and nothing else: the toolbar that holds the button does not move.
describe('CategorySortScroll (US-17.9): a keyboard-focused sort scrolls the sort window and nothing else', () => {
  const TOOLBAR_ID = 'category-toolbar';
  let toolbar: { scrollLeft: number; querySelector: (selector: string) => unknown };

  beforeEach(() => {
    toolbar = { scrollLeft: 0, querySelector: (selector: string) => (selector === '[data-sort-window]' ? row : null) };
    elements.set(TOOLBAR_ID, toolbar);
  });

  it('scrolls the sort window to a sort focused by keyboard that sticks out of it, and leaves the toolbar alone', () => {
    act(() => {
      root?.render(createElement(CategorySortScroll, { toolbarId: TOOLBAR_ID }));
    });
    row.focusIn(link);
    expect(row.scrollLeft).toBe(SCROLL_TO);
    expect(toolbar.scrollLeft).toBe(0);
  });
});
