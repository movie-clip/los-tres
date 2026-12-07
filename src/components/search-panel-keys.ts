// The key rules of the home search panel (S19.4, 02-ux § Keyboard and accessibility, ACs 43, 46,
// 47). Pure: no React, no DOM, no clock (the sort-commit.ts pattern). HeroSearchField reads the
// event, asks these rules, and applies the answer; typing resets the highlight in the field's own
// input handler, not here.

/** What the keys read: is a panel drawn (rows or a line), how many rows, which is highlighted, and is an answer held for the text. */
export type PanelKeyState = { open: boolean; rows: number; highlight: number | null; held: boolean };

/** The parts of a key event in the field the rules read. */
export type PanelKeyEvent = { key: string; isComposing: boolean };

export type PanelKeyResult = {
  open: boolean;
  highlight: number | null;
  /** open-row: open the highlighted row's page; submit: let the native form submit. */
  act: 'none' | 'open-row' | 'submit';
  preventDefault: boolean;
};

/** One key in the hero field, by the 02-ux § Keyboard table. */
export function panelKeyAction(state: PanelKeyState, event: PanelKeyEvent): PanelKeyResult {
  const unchanged: PanelKeyResult = { open: state.open, highlight: state.highlight, act: 'none', preventDefault: false };
  if (event.isComposing) return unchanged;

  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      const down = event.key === 'ArrowDown';
      if (state.rows <= 0) return unchanged;
      if (!state.open) {
        if (!state.held) return unchanged;
        return { open: true, highlight: down ? 0 : state.rows - 1, act: 'none', preventDefault: true };
      }
      let highlight: number | null;
      if (state.highlight === null) highlight = down ? 0 : state.rows - 1;
      else if (down) highlight = state.highlight + 1 < state.rows ? state.highlight + 1 : null;
      else highlight = state.highlight > 0 ? state.highlight - 1 : null;
      return { open: true, highlight, act: 'none', preventDefault: true };
    }
    case 'Enter':
      if (state.open && state.highlight !== null) {
        return { open: true, highlight: state.highlight, act: 'open-row', preventDefault: true };
      }
      return { ...unchanged, act: 'submit' };
    case 'Escape':
      // Open: close and stop the search field's own clear. Closed: the browser does what it does.
      return state.open ? { open: false, highlight: null, act: 'none', preventDefault: true } : unchanged;
    case 'Tab':
      return { open: false, highlight: null, act: 'none', preventDefault: false };
    default:
      return unchanged;
  }
}

/** The parts of a document key event the "/" guard reads. */
export type SlashEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  /** The target is an input, textarea, select or editable element. */
  targetEditable: boolean;
  /** A dialog is open (the car picker). */
  dialogOpen: boolean;
};

/**
 * Whether "/" focuses the hero field (AC 46). Shift is allowed: "/" is Shift+7 on a Spanish
 * keyboard, so only the key value counts.
 */
export function slashShortcutApplies(event: SlashEvent): boolean {
  return (
    event.key === '/' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.isComposing &&
    !event.defaultPrevented &&
    !event.targetEditable &&
    !event.dialogOpen
  );
}
