import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SearchBarCloseOnLeave } from '@/components/SearchBarCloseOnLeave';

// D-41 of run 2027-01-01 (S20.3): the phone search bar closes when its page is left, so a page kept by the browser's
// back-forward cache comes back with the bar closed. Real React over a small stand-in for the document, as in
// home-oil-change-reveal.test.ts. What the browser itself does on Back is not shown here.
const BAR_ID = 'una-barra';

type BarState = 'modal' | 'popover' | 'closed';

/** A dialog as the browser keeps it: open as a modal, open as a popover, or closed. Closing a closed one is counted too. */
function makeBar(state: BarState, { popoverSupport = true } = {}) {
  return {
    state,
    closings: 0,
    get open(): boolean {
      return this.state === 'modal';
    },
    close() {
      this.closings += 1;
      if (this.state === 'modal') this.state = 'closed';
    },
    matches(selector: string) {
      if (!popoverSupport) throw new SyntaxError(`unknown selector ${selector}`);
      return selector === ':popover-open' && this.state === 'popover';
    },
    ...(popoverSupport
      ? {
          hidePopover(this: { state: BarState; closings: number }) {
            this.closings += 1;
            if (this.state === 'popover') this.state = 'closed';
          },
        }
      : {}),
  };
}

let root: Root | null;
let bar: ReturnType<typeof makeBar>;
let leaveListeners: Set<() => void>;

/** What the browser does when the page is left, whether it then keeps the page or drops it. */
const leavePage = () => {
  for (const listener of [...leaveListeners]) listener();
};

const mount = () =>
  act(() => {
    root?.render(createElement(SearchBarCloseOnLeave, { barId: BAR_ID }));
  });

beforeEach(() => {
  leaveListeners = new Set();
  const doc = {
    nodeType: 9,
    activeElement: null,
    defaultView: undefined as unknown,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getElementById: (id: string) => (id === BAR_ID ? bar : null),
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
  const win = {
    document: doc,
    HTMLIFrameElement: class {},
    addEventListener(type: string, listener: () => void) {
      if (type === 'pagehide') leaveListeners.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      if (type === 'pagehide') leaveListeners.delete(listener);
    },
  };
  doc.defaultView = win;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  root = createRoot(container as unknown as HTMLElement);
});

afterEach(() => {
  if (root !== null) {
    const open = root;
    act(() => open.unmount());
  }
  vi.unstubAllGlobals();
});

describe('SearchBarCloseOnLeave (S20.3, D-41): leaving the page closes the bar', () => {
  it.each(['modal', 'popover'] as const)('closes a bar open as a %s when the page is left, and not before', (state) => {
    bar = makeBar(state);
    mount();
    expect(bar.state).toBe(state);
    leavePage();
    expect(bar.state).toBe('closed');
  });

  it('closes it again on a later leave: the page may be kept and come back more than once', () => {
    bar = makeBar('modal');
    mount();
    leavePage();
    bar.state = 'modal';
    leavePage();
    expect(bar.state).toBe('closed');
  });

  it('leaves a closed bar alone, with and without popover support', () => {
    for (const popoverSupport of [true, false]) {
      bar = makeBar('closed', { popoverSupport });
      mount();
      leavePage();
      expect(bar.closings).toBe(0);
    }
  });

  it('stops listening when it unmounts', () => {
    bar = makeBar('modal');
    mount();
    expect(leaveListeners.size).toBe(1);
    act(() => root?.unmount());
    root = null;
    expect(leaveListeners.size).toBe(0);
  });
});
