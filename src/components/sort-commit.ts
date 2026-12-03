// The commit rules of the category sort control (S17.1b, D-3, UX § Behaviour). Pure: no
// React, no DOM, no clock. `shown` is the select's current value, `applied` the sort the
// list is in now, `drawn` whether the "Ordenar" button is in the page (no script yet, or
// a choice made before the script was ready). `CategorySort` maps 'commit' to the form's
// own submit and 'revert' to putting the select back to `applied`.

export type SortAction = 'commit' | 'revert' | 'none';

/** The parts of a key event the rules read. */
export type SortKey = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
};

const STEP_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * Whether a key press on the closed select steps it to another option (D-3): the arrows
 * (without Alt, which opens the list), Home, End, the page keys and typing a character.
 * A change that follows such a key is a step and never navigates. Space, Enter, Escape,
 * Tab, F4 and any Ctrl or Meta chord are not steps.
 */
export function isSortStepKey({ key, altKey, ctrlKey, metaKey }: SortKey): boolean {
  if (ctrlKey || metaKey) return false;
  if (key.startsWith('Arrow')) return STEP_KEYS.has(key) && !altKey;
  if (STEP_KEYS.has(key)) return true;
  return key.length === 1 && key !== ' ';
}

/**
 * Enter applies the shown option when it is not the applied one (UX § Behaviour: Enter
 * does nothing natively on a closed select). Escape puts a stepped option back, only
 * while the button is gone: with the button drawn, it is the visitor's way to apply.
 */
export function sortKeyAction(key: string, shown: string, applied: string, drawn: boolean): SortAction {
  if (key === 'Enter') return shown !== applied ? 'commit' : 'none';
  if (key === 'Escape') return !drawn && shown !== applied ? 'revert' : 'none';
  return 'none';
}

/**
 * A change commits when it is not a keyboard step and the shown option is not the applied
 * one (a choice in the opened list, a tap). Choosing the applied option requests nothing.
 */
export function sortChangeAction(shown: string, applied: string, stepping: boolean): SortAction {
  return !stepping && shown !== applied ? 'commit' : 'none';
}

/** Leaving the select never navigates: a stepped option goes back to the applied one while the button is gone. */
export function sortBlurAction(shown: string, applied: string, drawn: boolean): SortAction {
  return !drawn && shown !== applied ? 'revert' : 'none';
}
