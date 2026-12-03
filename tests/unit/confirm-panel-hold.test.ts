import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmPanel, type ConfirmPanelProps } from '@/components/admin/ConfirmPanel';

// US-3.9 (T3.9.3), D-22: while a delete is pending, "Cancelar" and Escape do nothing, so a pending action cannot
// be left looking cancelled; the disable confirm, which does not set `holdWhilePending`, still closes while
// pending as it always did. There is no DOM in the unit project, so the component function is called with the
// two hooks it reads replaced (`useId`, and `useFormStatus` for the pending state) and its element tree is read:
// the cancel button's handler and the root's Escape handler are called with a stand-in event.

const hoisted = vi.hoisted(() => ({ pending: false }));

vi.mock('react', async (importOriginal) => ({ ...(await importOriginal<typeof import('react')>()), useId: () => 'titulo' }));
vi.mock('react-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-dom')>()),
  useFormStatus: () => ({ pending: hoisted.pending, data: null, method: null, action: null }),
}));

beforeEach(() => {
  hoisted.pending = false;
});

const PROPS = {
  title: 'Título',
  body: 'Cuerpo',
  cancelLabel: 'Cancelar',
  confirmLabel: 'Sí',
  confirmPendingLabel: 'Eliminando…',
} satisfies Omit<ConfirmPanelProps, 'onCancel'>;

/** Every element of a tree, depth first. */
function elementsOf(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elementsOf);
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<Record<string, unknown>>;
  return [element, ...elementsOf(element.props.children as ReactNode)];
}

function panel(o: { hold: boolean }) {
  const onCancel = vi.fn();
  const root = ConfirmPanel({ ...PROPS, onCancel, ...(o.hold ? { holdWhilePending: true } : {}) }) as ReactElement<{
    onKeyDown: (event: { key: string; preventDefault: () => void }) => void;
  }>;
  const cancel = elementsOf(root).find((element) => element.props['data-testid'] === 'source-cancel' || element.props.testId === 'source-cancel');
  if (!cancel) throw new Error('no cancel control in the panel');
  const press = () => (cancel.props.onClick as () => void)();
  const escape = () => {
    const preventDefault = vi.fn();
    root.props.onKeyDown({ key: 'Escape', preventDefault });
    return preventDefault;
  };
  return { onCancel, cancel, press, escape, root };
}

describe('the held panel (holdWhilePending, the feed delete)', () => {
  it('idle: Cancelar and Escape close it, and Cancelar is not aria-disabled', () => {
    const { onCancel, cancel, press, escape } = panel({ hold: true });

    expect(cancel.props['aria-disabled']).toBeUndefined();
    press();
    expect(onCancel).toHaveBeenCalledTimes(1);
    escape();
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('pending: Cancelar is aria-disabled (and a real button, still in the focus order) and ignores a press', () => {
    hoisted.pending = true;
    const { onCancel, cancel, press } = panel({ hold: true });

    expect(cancel.type).toBe('button');
    expect(cancel.props['aria-disabled']).toBe(true);
    expect(cancel.props.disabled).toBeUndefined();
    press();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('pending: Escape does nothing, and its default is still prevented', () => {
    hoisted.pending = true;
    const { onCancel, escape } = panel({ hold: true });

    const preventDefault = escape();

    expect(onCancel).not.toHaveBeenCalled();
    expect(preventDefault).toHaveBeenCalled();
  });

  it('a key other than Escape is no cancel, idle or pending', () => {
    for (const pending of [false, true]) {
      hoisted.pending = pending;
      const { onCancel, root } = panel({ hold: true });
      root.props.onKeyDown({ key: 'Enter', preventDefault: vi.fn() });
      expect(onCancel).not.toHaveBeenCalled();
    }
  });
});

describe('the default panel (the disable confirm) closes while pending, as before', () => {
  it('Cancelar and Escape both call onCancel with the form pending', () => {
    hoisted.pending = true;
    const { onCancel, press, escape } = panel({ hold: false });

    press();
    escape();

    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('is not the held button: it is the shared ActionButton, which has no aria-disabled', () => {
    hoisted.pending = true;
    const { cancel } = panel({ hold: false });
    expect(cancel.props['aria-disabled']).toBeUndefined();
    expect(cancel.type).not.toBe('button');
  });
});
