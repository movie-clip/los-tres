import { describe, expect, it } from 'vitest';

import { isSortStepKey, sortBlurAction, sortChangeAction, sortKeyAction, type SortKey } from '@/components/sort-commit';

// S17.1b (D-3, UX § Behaviour): the four rules that decide when the category sort applies. They are pure, so each
// row of the decision table is a call. `shown` is the select's value, `applied` the sort the list is in, `drawn`
// whether the "Ordenar" button is in the page. The component maps 'commit' to the form's own submit and 'revert'
// to putting the select back; that mapping is tests/unit/category-sort-scripted.test.ts.

const key = (name: string, mods: Partial<Omit<SortKey, 'key'>> = {}): SortKey => ({
  key: name,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...mods,
});

describe('isSortStepKey: a key that steps the closed select to another option never applies it (AC 13)', () => {
  it.each(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])('%s is a step', (name) => {
    expect(isSortStepKey(key(name))).toBe(true);
  });

  it.each(['a', 'Z', 'm', '5', 'ñ'])('typing %s (a one-character key) is a step: it selects the option that starts with it', (name) => {
    expect(isSortStepKey(key(name))).toBe(true);
  });

  it.each(['Enter', 'Escape', 'Tab', ' ', 'F4', 'Shift', 'Control', 'Alt', 'Meta', 'Backspace', 'Delete', 'CapsLock'])(
    '%s is not a step',
    (name) => {
      expect(isSortStepKey(key(name))).toBe(false);
    },
  );

  it.each(['ArrowDown', 'ArrowUp'])('Alt+%s opens the list and is not a step', (name) => {
    expect(isSortStepKey(key(name, { altKey: true }))).toBe(false);
  });

  it.each([
    ['Ctrl+a', key('a', { ctrlKey: true })],
    ['Meta+a', key('a', { metaKey: true })],
    ['Ctrl+ArrowDown', key('ArrowDown', { ctrlKey: true })],
    ['Meta+Home', key('Home', { metaKey: true })],
    ['Ctrl+PageDown', key('PageDown', { ctrlKey: true })],
  ])('%s is a chord, not a step', (_name, event) => {
    expect(isSortStepKey(event)).toBe(false);
  });

  it('is not fooled by a named key that merely starts with Arrow', () => {
    expect(isSortStepKey(key('ArrowFoo'))).toBe(false);
  });

  it('reads only the key and its three modifiers: an event with more fields gives the same answer', () => {
    const event = { ...key('ArrowDown'), shiftKey: true, repeat: true, code: 'ArrowDown' };
    expect(isSortStepKey(event)).toBe(true);
  });
});

describe('sortKeyAction: Enter applies a shown option, Escape puts a stepped one back only with the button gone', () => {
  it.each([
    // [key, shown, applied, drawn, action]
    ['Enter', 'precio-desc', 'precio-asc', true, 'commit'],
    ['Enter', 'precio-desc', 'precio-asc', false, 'commit'],
    ['Enter', 'precio-asc', 'precio-asc', true, 'none'],
    ['Enter', 'precio-asc', 'precio-asc', false, 'none'],
    ['Escape', 'precio-desc', 'precio-asc', false, 'revert'],
    ['Escape', 'precio-desc', 'precio-asc', true, 'none'],
    ['Escape', 'precio-asc', 'precio-asc', false, 'none'],
    ['Escape', 'precio-asc', 'precio-asc', true, 'none'],
  ] as const)('%s with shown %s, applied %s, button drawn %s is %s', (name, shown, applied, drawn, action) => {
    expect(sortKeyAction(name, shown, applied, drawn)).toBe(action);
  });

  it.each(['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab', ' ', 'a', 'F4'])('%s does nothing here, whatever is shown', (name) => {
    for (const drawn of [true, false]) {
      expect(sortKeyAction(name, 'precio-desc', 'precio-asc', drawn)).toBe('none');
      expect(sortKeyAction(name, 'precio-asc', 'precio-asc', drawn)).toBe('none');
    }
  });
});

describe('sortChangeAction: a change that is not a keyboard step applies the shown option, unless it is the applied one', () => {
  it.each([
    // [shown, applied, stepping, action]
    ['precio-desc', 'precio-asc', false, 'commit'],
    ['precio-desc', 'precio-asc', true, 'none'],
    ['precio-asc', 'precio-asc', false, 'none'],
    ['precio-asc', 'precio-asc', true, 'none'],
  ] as const)('shown %s, applied %s, stepping %s is %s', (shown, applied, stepping, action) => {
    expect(sortChangeAction(shown, applied, stepping)).toBe(action);
  });

  it('never applies the option already shown as the applied sort, so choosing it again sends no request (AC 6)', () => {
    for (const value of ['precio-asc', 'precio-litro', 'precio-desc', 'nombre']) {
      expect(sortChangeAction(value, value, false)).toBe('none');
    }
  });

  it('applies each other option of the four, so the fourth on engine oil is reachable by a choice (AC 13)', () => {
    const four = ['precio-asc', 'precio-litro', 'precio-desc', 'nombre'];
    for (const applied of four) {
      for (const shown of four.filter((value) => value !== applied)) {
        expect(sortChangeAction(shown, applied, false), `${applied} to ${shown}`).toBe('commit');
      }
    }
  });

  it('answers commit or none and never a revert: a change is not undone by the rule that sees it', () => {
    for (const stepping of [true, false]) {
      expect(['commit', 'none']).toContain(sortChangeAction('precio-desc', 'precio-asc', stepping));
    }
  });
});

describe('sortBlurAction: leaving the select never applies it, and puts a stepped option back only with the button gone', () => {
  it.each([
    // [shown, applied, drawn, action]
    ['precio-desc', 'precio-asc', false, 'revert'],
    ['precio-desc', 'precio-asc', true, 'none'],
    ['precio-asc', 'precio-asc', false, 'none'],
    ['precio-asc', 'precio-asc', true, 'none'],
  ] as const)('shown %s, applied %s, button drawn %s is %s', (shown, applied, drawn, action) => {
    expect(sortBlurAction(shown, applied, drawn)).toBe(action);
  });

  it('never answers commit: Tab away is never a way to navigate (D-3)', () => {
    for (const drawn of [true, false]) {
      for (const shown of ['precio-asc', 'precio-desc']) {
        expect(sortBlurAction(shown, 'precio-asc', drawn)).not.toBe('commit');
      }
    }
  });
});

describe('the rules together: a keyboard visitor steps, then applies (AC 13, 14)', () => {
  it('a step key marks the change as a step, so the stepped option waits for Enter', () => {
    const applied = 'precio-asc';
    const stepped = 'precio-litro';
    expect(isSortStepKey(key('ArrowDown'))).toBe(true);
    expect(sortChangeAction(stepped, applied, true)).toBe('none');
    expect(sortBlurAction(stepped, applied, false)).toBe('revert');
    expect(sortKeyAction('Enter', stepped, applied, false)).toBe('commit');
  });

  it('a choice in the opened list follows no step key, so it applies at once', () => {
    expect(isSortStepKey(key('Enter'))).toBe(false);
    expect(sortChangeAction('precio-desc', 'precio-asc', false)).toBe('commit');
  });
});
