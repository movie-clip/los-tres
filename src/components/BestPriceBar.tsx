'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { GoLink } from './GoLink';
import { BEST_LINE_ID, watchBestLine } from './best-price-bar';
import styles from './BestPriceBar.module.css';

export type BestPriceBarProps = {
  /** "Mejor precio · {shopName}", the first best line's shop. */
  caption: string;
  /** The first best line's price, formatEuroCents text. */
  price: string;
  /** The same link the page gave that line: /go/<offer>, its accessible name and its visible words. */
  link: { href: string; accessibleName: string; label: string };
};

/**
 * The bar itself, with no hook. Hidden, it is inert (out of the tab order and not read) and says so in
 * data-shown; shown, it takes no focus, has no landmark and is not announced (AC 41, 43).
 */
export function BestPriceBarView({ caption, price, link, shown }: BestPriceBarProps & { shown: boolean }) {
  return (
    <div className={styles.bar} data-testid="best-price-bar" data-shown={shown ? 'true' : 'false'} inert={!shown}>
      <div className={styles.text}>
        <span className={styles.caption}>{caption}</span>
        <span className={styles.price}>{price}</span>
      </div>
      <GoLink
        href={link.href}
        accessibleName={link.accessibleName}
        label={link.label}
        className={styles.go}
        labelClassName={styles.label}
        testId="best-price-bar-go"
      />
    </div>
  );
}

/**
 * The room after the footer that lets the last content scroll clear of the bar (AC 42). Drawn only while the bar
 * is shown: while it is hidden nothing sits under the footer (#719).
 */
export function BestPriceBarSpacer({ shown }: { shown: boolean }) {
  if (!shown) return null;
  return <div className={styles.spacer} aria-hidden="true" />;
}

const subscribeNever = () => () => {};

/**
 * The phone's best-price bar (S19.13, ACs 36 to 44): the story's one client island, on a page that is whole
 * without it. Null on the server and while hydrating, so the server HTML has no bar, no spacer and nothing in
 * the tab order (AC 40). After mount it watches the first best line (BEST_LINE_ID) and portals the spacer and
 * the bar to the end of body, so the bar's link is last in the tab order and the footer scrolls clear of it.
 */
export function BestPriceBar(props: BestPriceBarProps) {
  // False on the server and while hydrating, true after (the CarControl precedent).
  const scripted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const line = document.getElementById(BEST_LINE_ID);
    // No line or no observer: no bar is ever shown, and the page stays whole.
    if (line === null || typeof IntersectionObserver === 'undefined') return;
    return watchBestLine(line, setShown, IntersectionObserver);
  }, []);

  if (!scripted) return null;
  return createPortal(
    <>
      <BestPriceBarSpacer shown={shown} />
      <BestPriceBarView {...props} shown={shown} />
    </>,
    document.body,
  );
}
