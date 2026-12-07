'use client';

import { useEffect } from 'react';

export type CategorySortScrollProps = {
  /** The id of the toolbar that scrolls sideways below 40rem. */
  toolbarId: string;
};

/**
 * With script, brings the chosen sort segment into view inside the toolbar once
 * on load (S19.5 AC 30, D6b). It only sets the toolbar's own horizontal scroll,
 * at once, and only when the row overflows and the segment lies outside it; the
 * page never scrolls. Draws nothing: without script the page is whole.
 */
export function CategorySortScroll({ toolbarId }: CategorySortScrollProps) {
  useEffect(() => {
    const toolbar = document.getElementById(toolbarId);
    if (toolbar === null || toolbar.scrollWidth <= toolbar.clientWidth) return;
    const chosen = toolbar.querySelector<HTMLElement>('a[aria-current="true"]');
    if (chosen === null) return;
    const box = toolbar.getBoundingClientRect();
    const segment = chosen.getBoundingClientRect();
    if (segment.right > box.right) toolbar.scrollLeft += segment.right - box.right;
    else if (segment.left < box.left) toolbar.scrollLeft -= box.left - segment.left;
  }, [toolbarId]);

  return null;
}
