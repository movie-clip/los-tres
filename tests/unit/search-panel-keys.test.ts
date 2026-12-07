import { describe, expect, it } from 'vitest';

import {
  panelKeyAction,
  slashShortcutApplies,
  type PanelKeyState,
  type SlashEvent,
} from '@/components/search-panel-keys';

// S19.4 T12 and T13 (04-design § Client, 02-ux § Keyboard and accessibility, ACs 43, 46, 47): the key rules
// of the home search panel, pure. The table of AC 43 cell by cell, then the "/" guard.

const closed = (overrides: Partial<PanelKeyState> = {}): PanelKeyState => ({
  open: false,
  rows: 4,
  highlight: null,
  held: false,
  ...overrides,
});
const open = (highlight: number | null, rows = 4): PanelKeyState => ({ open: true, rows, highlight, held: true });
const press = (state: PanelKeyState, key: string, isComposing = false) => panelKeyAction(state, { key, isComposing });

describe('panelKeyAction, ArrowDown (AC 43 a, c)', () => {
  it('highlights the first row of an open panel with none highlighted', () => {
    expect(press(open(null), 'ArrowDown')).toEqual({ open: true, highlight: 0, act: 'none', preventDefault: true });
  });

  it('moves to the next row', () => {
    expect(press(open(1), 'ArrowDown')).toMatchObject({ open: true, highlight: 2, preventDefault: true });
  });

  it('returns to no highlight after the last row, not to the first', () => {
    expect(press(open(3), 'ArrowDown')).toMatchObject({ open: true, highlight: null, preventDefault: true });
  });

  it('reopens a closed panel on the first row when an answer with rows is held', () => {
    expect(press(closed({ held: true }), 'ArrowDown')).toEqual({ open: true, highlight: 0, act: 'none', preventDefault: true });
  });

  it('does nothing on a closed panel with no answer held, or with an answer of no rows', () => {
    const nothing = { open: false, highlight: null, act: 'none', preventDefault: false };
    expect(press(closed(), 'ArrowDown')).toEqual(nothing);
    expect(press(closed({ held: true, rows: 0 }), 'ArrowDown')).toEqual(nothing);
  });

  it('does nothing on an open line with no rows (no match, failed)', () => {
    expect(press(open(null, 0), 'ArrowDown')).toEqual({ open: true, highlight: null, act: 'none', preventDefault: false });
  });
});

describe('panelKeyAction, ArrowUp (AC 43 b, c)', () => {
  it('highlights the last row of an open panel with none highlighted', () => {
    expect(press(open(null), 'ArrowUp')).toEqual({ open: true, highlight: 3, act: 'none', preventDefault: true });
  });

  it('moves to the previous row', () => {
    expect(press(open(2), 'ArrowUp')).toMatchObject({ highlight: 1, preventDefault: true });
  });

  it('returns to no highlight before the first row, not to the last', () => {
    expect(press(open(0), 'ArrowUp')).toMatchObject({ open: true, highlight: null, preventDefault: true });
  });

  it('reopens a closed panel on the last row when an answer with rows is held', () => {
    expect(press(closed({ held: true, rows: 2 }), 'ArrowUp')).toEqual({ open: true, highlight: 1, act: 'none', preventDefault: true });
  });

  it('does nothing on a closed panel with no answer held', () => {
    expect(press(closed(), 'ArrowUp')).toEqual({ open: false, highlight: null, act: 'none', preventDefault: false });
  });
});

describe('panelKeyAction, Enter (AC 43 d, e)', () => {
  it('opens the highlighted row and stops the form submit', () => {
    expect(press(open(2), 'Enter')).toEqual({ open: true, highlight: 2, act: 'open-row', preventDefault: true });
  });

  it('lets the native form submit with no row highlighted', () => {
    expect(press(open(null), 'Enter')).toEqual({ open: true, highlight: null, act: 'submit', preventDefault: false });
  });

  it('lets the native form submit with the panel closed', () => {
    expect(press(closed({ held: true }), 'Enter')).toEqual({ open: false, highlight: null, act: 'submit', preventDefault: false });
  });
});

describe('panelKeyAction, Escape and Tab (AC 43 f, g)', () => {
  it('closes an open panel, clears the highlight and stops the field clearing itself', () => {
    expect(press(open(1), 'Escape')).toEqual({ open: false, highlight: null, act: 'none', preventDefault: true });
    expect(press(open(null, 0), 'Escape')).toEqual({ open: false, highlight: null, act: 'none', preventDefault: true });
  });

  it('does nothing on a closed panel, so the browser may clear the field as usual', () => {
    expect(press(closed({ held: true }), 'Escape')).toEqual({ open: false, highlight: null, act: 'none', preventDefault: false });
  });

  it('closes the panel on Tab and lets focus move on', () => {
    expect(press(open(1), 'Tab')).toEqual({ open: false, highlight: null, act: 'none', preventDefault: false });
    expect(press(closed(), 'Tab')).toEqual({ open: false, highlight: null, act: 'none', preventDefault: false });
  });
});

describe('panelKeyAction, caret keys and composition (AC 43 h)', () => {
  it.each(['Home', 'End', 'ArrowLeft', 'ArrowRight', 'a', 'Shift'])('never acts on %s', (key) => {
    expect(press(open(1), key)).toEqual({ open: true, highlight: 1, act: 'none', preventDefault: false });
  });

  it.each(['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'])('ignores %s while an IME composes', (key) => {
    expect(press(open(1), key, true)).toEqual({ open: true, highlight: 1, act: 'none', preventDefault: false });
  });
});

const slash = (overrides: Partial<SlashEvent> = {}): SlashEvent => ({
  key: '/',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  isComposing: false,
  defaultPrevented: false,
  targetEditable: false,
  dialogOpen: false,
  ...overrides,
});

describe('slashShortcutApplies (ACs 46, 47)', () => {
  it('acts on a bare "/" with focus outside any field', () => {
    expect(slashShortcutApplies(slash())).toBe(true);
  });

  it('acts with Shift, which types "/" on a Spanish keyboard (Shift+7)', () => {
    // Shift is not in the event shape: the key value "/" is what counts.
    expect(slashShortcutApplies(slash({ key: '/' }))).toBe(true);
  });

  it('acts on no other key', () => {
    expect(slashShortcutApplies(slash({ key: '7' }))).toBe(false);
    expect(slashShortcutApplies(slash({ key: '?' }))).toBe(false);
  });

  it('does nothing in an input, textarea, select or editable element', () => {
    expect(slashShortcutApplies(slash({ targetEditable: true }))).toBe(false);
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'] as const)('does nothing with %s held', (modifier) => {
    expect(slashShortcutApplies(slash({ [modifier]: true }))).toBe(false);
  });

  it('does nothing while a dialog is open (the car picker)', () => {
    expect(slashShortcutApplies(slash({ dialogOpen: true }))).toBe(false);
  });

  it('does nothing during an IME composition', () => {
    expect(slashShortcutApplies(slash({ isComposing: true }))).toBe(false);
  });

  it('does nothing when another handler already took the key', () => {
    expect(slashShortcutApplies(slash({ defaultPrevented: true }))).toBe(false);
  });
});
