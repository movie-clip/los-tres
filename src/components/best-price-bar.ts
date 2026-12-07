// The rule of the phone's best-price bar (S19.13, AC 36). Pure: no React, no DOM read of its own; the observer
// class is passed in, so a test drives it with a fake.

/** The id the page sets on the first best line's ShopLine, and the island looks up after mount. */
export const BEST_LINE_ID = 'mejor-precio';

type BarEntry = { isIntersecting: boolean; boundingClientRect: { bottom: number } };

/** Shown only once the line has gone above the window; a line in view, or still below it, hides the bar. */
export function isBarShown(entry: BarEntry): boolean {
  return !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
}

/** Watches the line with threshold 0 and reports the rule for the last entry of each delivery; returns the disconnect. */
export function watchBestLine(
  target: Element,
  onChange: (shown: boolean) => void,
  Observer: typeof IntersectionObserver,
): () => void {
  const observer = new Observer(
    (entries) => {
      const last = entries[entries.length - 1];
      if (last !== undefined) onChange(isBarShown(last));
    },
    { threshold: 0 },
  );
  observer.observe(target);
  return () => observer.disconnect();
}
