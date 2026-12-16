'use client';

import { useEffect } from 'react';

import { revealInRow } from './HomeOilChangeReveal';

export type CategorySortScrollProps = {
  /** The id of the toolbar; the sort window it scrolls is the toolbar's `[data-sort-window]` element. */
  toolbarId: string;
};

/**
 * With script, two things on the sort window, the box that scrolls the sorts sideways beside the pinned "Filtros"
 * button below 40rem (US-17.9): once on load it brings the chosen sort into view (S19.5 AC 30, US-17.9 AC 3, 25),
 * only when the window overflows, the sort is not the first and it lies outside the window; and a sort that takes the
 * keyboard focus is brought whole into the window by the home row's rule, `revealInRow` (US-17.9 AC 9, 10). Only the
 * window's own horizontal scroll is set, at once; the toolbar and the page never move. Draws nothing: without script
 * the page is whole.
 */
export function CategorySortScroll({ toolbarId }: CategorySortScrollProps) {
  useEffect(() => {
    const sorts = document.getElementById(toolbarId)?.querySelector<HTMLElement>('[data-sort-window]') ?? null;
    if (sorts === null) return;
    revealChosen(sorts);
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Element) revealInRow(sorts, event.target);
    };
    sorts.addEventListener('focusin', onFocusIn);
    return () => sorts.removeEventListener('focusin', onFocusIn);
  }, [toolbarId]);

  return null;
}

function revealChosen(sorts: HTMLElement): void {
  if (sorts.scrollWidth <= sorts.clientWidth) return;
  const chosen = sorts.querySelector<HTMLElement>('a[aria-current="true"]');
  // The first segment is the default and sits at scroll 0: leave the window there.
  if (chosen === null || chosen.closest('li')?.previousElementSibling == null) return;
  const box = sorts.getBoundingClientRect();
  const segment = chosen.getBoundingClientRect();
  if (segment.right > box.right) sorts.scrollLeft += segment.right - box.right;
  else if (segment.left < box.left) sorts.scrollLeft -= box.left - segment.left;
}
