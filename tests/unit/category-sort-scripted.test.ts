import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CategorySort, type CategorySortProps } from '@/components/CategorySort';

// S17.1b (AC 1, 6, 10 to 12, 13, 14, 24): the scripted states of the category sort control. There is no DOM in the
// unit project, so the component function is called with the three hooks it reads replaced (`useState` for the
// mode, `useRef` for the select, the button and the keyboard-step mark, `useEffect` to capture the mount effect),
// and its element tree is read: the button, the hint and the select's description per mode, and the handlers of
// the select called with a stand-in event. The server markup, which is the first mode, is also the no-script page:
// tests/unit/category-components.test.ts. This file mocks `react` for the whole file, so it holds no server render.
//
// The component's three modes: 'server' (the server render and the hydration render), 'applied' (the script runs
// and the select showed the applied sort: no button) and 'pending' (the script runs and the select already
// showed another option: the button stays). The rules each handler applies are tests/unit/sort-commit.test.ts.

type Mode = 'server' | 'applied' | 'pending';
type Ref = { current: unknown };

const hoisted = vi.hoisted(() => ({
  mode: 'server' as 'server' | 'applied' | 'pending',
  initialMode: undefined as unknown,
  setMode: vi.fn(),
  refs: [] as { current: unknown }[],
  refIndex: 0,
  effects: [] as { run: () => void | (() => void); deps: readonly unknown[] | undefined }[],
}));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useState: (initial: unknown) => {
    hoisted.initialMode = initial;
    return [hoisted.mode, hoisted.setMode];
  },
  useRef: (initial: unknown) => {
    const ref = hoisted.refs[hoisted.refIndex] ?? { current: initial };
    hoisted.refs[hoisted.refIndex] = ref;
    hoisted.refIndex += 1;
    return ref;
  },
  useEffect: (run: () => void | (() => void), deps?: readonly unknown[]) => {
    hoisted.effects.push({ run, deps });
  },
}));

const HINT = 'Pulsa Intro para aplicar el orden elegido.';
const OPTIONS = [
  { value: 'precio-asc', label: 'Menor precio' },
  { value: 'precio-litro', label: 'Menor precio por litro' },
  { value: 'precio-desc', label: 'Mayor precio' },
  { value: 'nombre', label: 'Nombre (A a Z)' },
];
const APPLIED = 'precio-asc';

type Tree = ReactElement<Record<string, unknown>>;

/** Every element of a tree, depth first. */
function elementsOf(node: ReactNode): Tree[] {
  if (Array.isArray(node)) return node.flatMap(elementsOf);
  if (!isValidElement(node)) return [];
  const element = node as Tree;
  return [element, ...elementsOf(element.props.children as ReactNode)];
}

type FakeSelect = { value: string; form: { requestSubmit: ReturnType<typeof vi.fn> }; focus: ReturnType<typeof vi.fn> };

type KeyInit = { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean };

/**
 * One mounted control: the component called with its hooks answering as `mode`, the refs it keeps held across
 * renders (as React holds them), and the fake DOM nodes it reads through them.
 */
function mount(o: { mode?: Mode; shown?: string; applied?: string; applyHint?: string | null; omitHint?: boolean; note?: string | null } = {}) {
  const applied = o.applied ?? APPLIED;
  const select: FakeSelect = { value: o.shown ?? applied, form: { requestSubmit: vi.fn() }, focus: vi.fn() };
  const button = { name: 'button' };
  hoisted.mode = o.mode ?? 'server';
  hoisted.setMode.mockClear();
  hoisted.effects = [];
  const selectRef: Ref = { current: select };
  const buttonRef: Ref = { current: button };
  const steppingRef: Ref = { current: false };
  const props: CategorySortProps = {
    action: '/categoria/aceite-de-motor',
    label: 'Ordenar por',
    submitLabel: 'Ordenar',
    name: 'orden',
    options: OPTIONS,
    selected: applied,
    hidden: [
      { name: 'marca', value: 'castrol' },
      { name: 'coche', value: 'seat-leon' },
    ],
    ...(o.omitHint ? {} : { applyHint: o.applyHint === undefined ? HINT : o.applyHint }),
    ...(o.note === undefined ? {} : { note: o.note }),
  };
  // Held across renders: the same three refs in the same order, as React gives them back on every render.
  const render = () => {
    hoisted.refs = [selectRef, buttonRef, steppingRef];
    hoisted.refIndex = 0;
    return CategorySort(props) as Tree;
  };
  const root = render();
  const all = elementsOf(root);
  const byTestId = (id: string) => all.find((element) => element.props['data-testid'] === id);
  const selectElement = byTestId('category-sort-select');
  if (!selectElement) throw new Error('no select in the control');
  const handlers = selectElement.props as {
    onChange: (event: unknown) => void;
    onKeyDown: (event: unknown) => void;
    onBlur: (event: unknown) => void;
  };
  const event = (extra: object = {}) => ({ currentTarget: select, ...extra });
  const keyEvent = (init: KeyInit) => {
    const preventDefault = vi.fn();
    return { preventDefault, event: event({ altKey: false, ctrlKey: false, metaKey: false, ...init, preventDefault }) };
  };
  return {
    root,
    all,
    select,
    selectElement,
    selectRef,
    buttonRef,
    button: byTestId('category-sort-submit'),
    hint: all.find((element) => element.props.id === 'category-sort-hint'),
    byTestId,
    stepping: steppingRef,
    change: () => handlers.onChange(event()),
    blur: () => handlers.onBlur(event()),
    press(init: KeyInit | string) {
      const { preventDefault, event: pressed } = keyEvent(typeof init === 'string' ? { key: init } : init);
      handlers.onKeyDown(pressed);
      return preventDefault;
    },
    mountEffect: () => {
      const effect = hoisted.effects[0];
      if (!effect) throw new Error('the control registered no effect');
      return effect;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the three modes as the element tree (AC 10, 11, 12, 24)', () => {
  it('starts in the server mode: the first render, which the server and the hydration share, holds no scripted state', () => {
    mount();
    expect(hoisted.initialMode).toBe('server');
  });

  it("'server': the button is drawn, and there is no hint and no description", () => {
    const { button, hint, selectElement } = mount({ mode: 'server' });
    expect(button).toBeDefined();
    expect(button?.props.type).toBe('submit');
    expect(button?.props.children).toBe('Ordenar');
    expect(hint).toBeUndefined();
    expect(selectElement.props['aria-describedby']).toBeUndefined();
  });

  it("'applied': the button is not in the tree at all, so it is not drawn, not in the Tab order and not in the accessibility tree", () => {
    const { button, all } = mount({ mode: 'applied' });
    expect(button).toBeUndefined();
    expect(all.filter((element) => element.type === 'button')).toHaveLength(0);
  });

  it("'applied': the hint is a hidden span holding the finished text, and the select is described by it", () => {
    const { hint, selectElement } = mount({ mode: 'applied' });
    expect(hint).toBeDefined();
    expect(hint?.type).toBe('span');
    expect(hint?.props.hidden).toBe(true);
    expect(hint?.props.children).toBe(HINT);
    expect(typeof hint?.props.id).toBe('string');
    expect(selectElement.props['aria-describedby']).toBe(hint?.props.id);
  });

  it("'pending': the button stays and works, and the hint and the description are there too", () => {
    const { button, hint, selectElement } = mount({ mode: 'pending', shown: 'precio-desc' });
    expect(button).toBeDefined();
    expect(button?.props.type).toBe('submit');
    expect(button?.props.disabled).toBeUndefined();
    expect(button?.props.hidden).toBeUndefined();
    expect(hint?.props.children).toBe(HINT);
    expect(selectElement.props['aria-describedby']).toBe(hint?.props.id);
  });

  it.each([
    ['null', { applyHint: null }],
    ['omitted', { omitHint: true }],
  ])('draws no hint and no description in any mode when the hint is %s', (_name, hintProps) => {
    for (const mode of ['server', 'applied', 'pending'] as const) {
      const { hint, selectElement } = mount({ mode, ...hintProps });
      expect(hint, mode).toBeUndefined();
      expect(selectElement.props['aria-describedby'], mode).toBeUndefined();
    }
  });

  it('keeps the button out only in the applied mode, whatever the hint (the hint never decides the button)', () => {
    expect(mount({ mode: 'applied', applyHint: null }).button).toBeUndefined();
    expect(mount({ mode: 'pending', applyHint: null }).button).toBeDefined();
    expect(mount({ mode: 'server', applyHint: HINT }).button).toBeDefined();
  });

  it.each(['server', 'applied', 'pending'] as const)('%s: the label, the select, its options, the hidden fields and the form are as the server drew them (AC 15)', (mode) => {
    const { root, all, selectElement } = mount({ mode, note: 'Una nota.' });
    expect(root.type).toBe('form');
    expect(root.props.action).toBe('/categoria/aceite-de-motor');
    expect(root.props.method).toBe('get');
    expect(selectElement.props.name).toBe('orden');
    const label = all.find((element) => element.type === 'label');
    expect(label?.props.htmlFor).toBe(selectElement.props.id);
    expect(all.filter((element) => element.type === 'option').map((element) => element.props.value)).toEqual(OPTIONS.map((option) => option.value));
    expect(
      all.filter((element) => element.type === 'input').map((element) => [element.props.type, element.props.name, element.props.value]),
    ).toEqual([
      ['hidden', 'marca', 'castrol'],
      ['hidden', 'coche', 'seat-leon'],
    ]);
    expect(all.find((element) => element.props['data-testid'] === 'category-sort-note')?.props.children).toBe('Una nota.');
  });

  it('keeps the select uncontrolled, so a choice made before the script runs survives hydration (AC 11)', () => {
    const { selectElement } = mount({ applied: 'precio-desc' });
    expect(selectElement.props.defaultValue).toBe('precio-desc');
    expect('value' in selectElement.props).toBe(false);
  });

  it('puts the hint inside the form, so the description is read with the select', () => {
    const { root, hint } = mount({ mode: 'applied' });
    expect(elementsOf(root.props.children as ReactNode)).toContain(hint);
  });
});

describe('the mount effect decides the mode once, from what the select shows (AC 11, 12)', () => {
  const stubBrowser = (activeElement: unknown) => {
    const added: { type: string; listener: (event: { persisted: boolean }) => void }[] = [];
    const removed: { type: string; listener: unknown }[] = [];
    vi.stubGlobal('document', { activeElement });
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: (event: { persisted: boolean }) => void) => added.push({ type, listener }),
      removeEventListener: (type: string, listener: unknown) => removed.push({ type, listener }),
    });
    return { added, removed };
  };

  it('runs again only when the applied sort changes', () => {
    expect(mount().mountEffect().deps).toEqual([APPLIED]);
    expect(mount({ applied: 'nombre' }).mountEffect().deps).toEqual(['nombre']);
  });

  it('applied: the select shows the applied sort, so the button goes', () => {
    stubBrowser(null);
    const control = mount({ shown: APPLIED });
    control.mountEffect().run();
    expect(hoisted.setMode).toHaveBeenCalledTimes(1);
    expect(hoisted.setMode).toHaveBeenCalledWith('applied');
    expect(control.select.focus).not.toHaveBeenCalled();
  });

  it('pending: the select already shows another option (an early choice, or a value the browser restored), so the button stays and nothing is applied or undone', () => {
    stubBrowser(null);
    const control = mount({ shown: 'precio-desc' });
    control.mountEffect().run();
    expect(hoisted.setMode).toHaveBeenCalledTimes(1);
    expect(hoisted.setMode).toHaveBeenCalledWith('pending');
    expect(control.select.value).toBe('precio-desc');
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it('moves focus to the select before the button leaves, when the button has it', () => {
    const control = mount({ shown: APPLIED });
    stubBrowser(control.buttonRef.current);
    control.mountEffect().run();
    expect(control.select.focus).toHaveBeenCalledTimes(1);
    expect(control.select.focus.mock.invocationCallOrder[0]).toBeLessThan(hoisted.setMode.mock.invocationCallOrder[0] ?? 0);
    expect(hoisted.setMode).toHaveBeenCalledWith('applied');
  });

  it('leaves focus alone when something else has it', () => {
    stubBrowser({ name: 'another control' });
    const control = mount({ shown: APPLIED });
    control.mountEffect().run();
    expect(control.select.focus).not.toHaveBeenCalled();
  });

  it('does nothing when the select is not there', () => {
    stubBrowser(null);
    const control = mount();
    control.selectRef.current = null;
    expect(control.mountEffect().run()).toBeUndefined();
    expect(hoisted.setMode).not.toHaveBeenCalled();
  });

  it('puts the select back to the applied sort when the page comes back from the back-forward cache (AC 7)', () => {
    const { added } = stubBrowser(null);
    const control = mount({ shown: APPLIED });
    control.mountEffect().run();
    expect(added.map((entry) => entry.type)).toEqual(['pageshow']);
    control.select.value = 'precio-desc';
    added[0]?.listener({ persisted: true });
    expect(control.select.value).toBe(APPLIED);
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it('leaves a fresh load alone: a page that is not restored keeps whatever the select shows', () => {
    const { added } = stubBrowser(null);
    const control = mount({ shown: APPLIED });
    control.mountEffect().run();
    control.select.value = 'precio-desc';
    added[0]?.listener({ persisted: false });
    expect(control.select.value).toBe('precio-desc');
  });

  it('removes its page listener when it unmounts, the very one it added', () => {
    const { added, removed } = stubBrowser(null);
    const control = mount({ shown: APPLIED });
    const cleanup = control.mountEffect().run();
    expect(typeof cleanup).toBe('function');
    (cleanup as () => void)();
    expect(removed).toEqual([{ type: 'pageshow', listener: added[0]?.listener }]);
  });
});

describe('a choice applies through the form itself, once (AC 1, 6)', () => {
  it.each(['applied', 'pending'] as const)('%s: choosing another option submits the form once', (mode) => {
    const control = mount({ mode, shown: 'precio-desc' });
    control.change();
    expect(control.select.form.requestSubmit).toHaveBeenCalledTimes(1);
    expect(control.select.form.requestSubmit).toHaveBeenCalledWith();
  });

  it.each(['applied', 'pending'] as const)('%s: choosing the option already applied sends nothing', (mode) => {
    const control = mount({ mode, shown: APPLIED });
    control.change();
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it('submits for each of the three other options of engine oil, the fourth included (AC 13)', () => {
    for (const option of OPTIONS.filter((entry) => entry.value !== APPLIED)) {
      const control = mount({ mode: 'applied', shown: option.value });
      control.change();
      expect(control.select.form.requestSubmit, option.value).toHaveBeenCalledTimes(1);
    }
  });

  it('survives a select with no form: nothing to submit, nothing thrown', () => {
    const control = mount({ mode: 'applied', shown: 'precio-desc' });
    (control.select as unknown as { form: null }).form = null;
    expect(() => control.change()).not.toThrow();
  });
});

describe('a keyboard step is never an apply (AC 13, D-3)', () => {
  it.each(['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp', 'b'])('%s moves the shown option and the change it causes sends nothing', (name) => {
    const control = mount({ mode: 'applied', shown: APPLIED });
    control.press(name);
    control.select.value = 'precio-litro';
    control.change();
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
    expect(control.select.value).toBe('precio-litro');
  });

  it('is a step only in the task of its own key: after it, a choice in the opened list applies', () => {
    const control = mount({ mode: 'applied', shown: APPLIED });
    control.press('ArrowDown');
    expect(control.stepping.current).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    vi.runAllTimers();
    expect(control.stepping.current).toBe(false);
    control.select.value = 'precio-desc';
    control.change();
    expect(control.select.form.requestSubmit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Enter'],
    ['Escape'],
    ['Tab'],
    [' '],
    ['F4'],
    ['Shift'],
  ])('%s is not a step: it marks nothing', (name) => {
    const control = mount({ mode: 'applied', shown: APPLIED });
    control.press(name);
    expect(control.stepping.current).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Alt+ArrowDown opens the list: it is not a step, so the choice made in the list applies', () => {
    const control = mount({ mode: 'applied', shown: APPLIED });
    control.press({ key: 'ArrowDown', altKey: true });
    control.select.value = 'precio-desc';
    control.change();
    expect(control.select.form.requestSubmit).toHaveBeenCalledTimes(1);
  });

  it('a step does not apply, revert or prevent anything by itself', () => {
    const control = mount({ mode: 'applied', shown: 'precio-litro' });
    const preventDefault = control.press('ArrowDown');
    expect(preventDefault).not.toHaveBeenCalled();
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
    expect(control.select.value).toBe('precio-litro');
  });
});

describe('Enter applies a stepped option, Escape and leaving put it back (AC 14, D-3, D-8)', () => {
  it.each(['server', 'applied', 'pending'] as const)('%s: Enter on another option submits the form once and holds back the key', (mode) => {
    const control = mount({ mode, shown: 'precio-litro' });
    const preventDefault = control.press('Enter');
    expect(control.select.form.requestSubmit).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalled();
  });

  it.each(['server', 'applied', 'pending'] as const)('%s: Enter on the applied option sends nothing', (mode) => {
    const control = mount({ mode, shown: APPLIED });
    control.press('Enter');
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it('applied: Escape puts a stepped option back to the applied sort and sends nothing', () => {
    const control = mount({ mode: 'applied', shown: 'precio-litro' });
    control.press('Escape');
    expect(control.select.value).toBe(APPLIED);
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it.each(['server', 'pending'] as const)('%s: Escape leaves the choice, because the button is the way to apply it', (mode) => {
    const control = mount({ mode, shown: 'precio-litro' });
    control.press('Escape');
    expect(control.select.value).toBe('precio-litro');
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it('applied: leaving the select puts a stepped option back and never applies it (Tab away reverts)', () => {
    const control = mount({ mode: 'applied', shown: 'precio-litro' });
    control.blur();
    expect(control.select.value).toBe(APPLIED);
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it.each(['server', 'pending'] as const)('%s: leaving the select keeps the choice for the button, and applies nothing', (mode) => {
    const control = mount({ mode, shown: 'precio-litro' });
    control.blur();
    expect(control.select.value).toBe('precio-litro');
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it('applied: leaving the select on the applied sort changes nothing', () => {
    const control = mount({ mode: 'applied', shown: APPLIED });
    control.blur();
    expect(control.select.value).toBe(APPLIED);
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
  });

  it('walks a keyboard visitor: step, leave (reverts), step again, Enter (applies once)', () => {
    const control = mount({ mode: 'applied', shown: APPLIED });
    control.press('ArrowDown');
    control.select.value = 'precio-litro';
    control.change();
    vi.runAllTimers();
    control.blur();
    expect(control.select.value).toBe(APPLIED);
    control.press('ArrowDown');
    control.select.value = 'precio-desc';
    control.change();
    vi.runAllTimers();
    expect(control.select.form.requestSubmit).not.toHaveBeenCalled();
    control.press('Enter');
    expect(control.select.form.requestSubmit).toHaveBeenCalledTimes(1);
  });
});
