'use client';

import { useEffect } from 'react';

/** Clear space kept beside a focused link: the row's own --space-1 padding, which holds the 3px ring and its 2px offset. */
const CLEARANCE_PX = 8;

/**
 * Scrolls the row, at once, by just enough to hold a focused link and its ring. Chromium's own focus scroll leaves a
 * partly visible link where it is. Only for a focus the browser marks visible (the keyboard): a press also focuses
 * the link, and moving the row then would take the link from under the pointer before the click.
 */
export function revealInRow(row: HTMLElement, target: Element): void {
  if (!target.matches(':focus-visible')) return;
  const box = row.getBoundingClientRect();
  const link = target.getBoundingClientRect();
  const left = box.left + CLEARANCE_PX;
  const right = box.right - CLEARANCE_PX;
  if (link.left < left) row.scrollLeft += link.left - left;
  else if (link.right > right) row.scrollLeft += link.right - right;
}

/**
 * The oil-change row's one script (S19.8 CR-1, D-34). Draws nothing, stores nothing and sends nothing; without
 * script the block is whole.
 */
export function HomeOilChangeReveal({ rowId }: { rowId: string }) {
  useEffect(() => {
    const row = document.getElementById(rowId);
    if (row === null) return;
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Element) revealInRow(row, event.target);
    };
    row.addEventListener('focusin', onFocusIn);
    return () => row.removeEventListener('focusin', onFocusIn);
  }, [rowId]);

  return null;
}
