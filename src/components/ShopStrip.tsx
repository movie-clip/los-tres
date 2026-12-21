import { useId } from 'react';

import styles from './ShopStrip.module.css';

/** One shop card of the strip: finished strings and a finished link. */
export type ShopCardView = {
  /** The shop slug: the React key and `data-shop`. */
  key: string;
  /** The listing with this shop toggled in `tienda`, the rest kept, the page dropped. */
  href: string;
  name: string;
  /** The tile's initials, the card lines' rule. */
  initials: string;
  /** "7 productos". */
  products: string;
  /** "Más barata en 6"; `top` is the amber tag. Null for a shop that is never cheapest. */
  wins: { text: string; top: boolean } | null;
  /** The full accessible name: the visible words and what a press does. */
  ariaLabel: string;
  chosen: boolean;
};

/** The strip: its title, its hint and its cards, in the reader's order. */
export type ShopStripView = { title: string; hint: string; cards: ShopCardView[] };

/**
 * The shop strip (S19.12; S20.5): a section named by its title, holding one native details closed in the served
 * HTML at every width. The summary is the title (not a heading) and a drawn chevron; open, the hint and a row of
 * cards that scrolls sideways inside itself. Each card is one plain link that turns its shop on or off in the
 * address; a chosen card is marked as current and carries a drawn check. No script.
 */
export function ShopStrip({ view }: { view: ShopStripView }) {
  const headingId = useId();
  return (
    <section className={styles.strip} aria-labelledby={headingId} data-testid="category-shop-strip">
      <details className={styles.fold}>
        <summary className={styles.summary}>
          <span id={headingId} className={styles.title} data-testid="category-shop-strip-title">
            {view.title}
          </span>
          <span className={styles.chevron} aria-hidden="true" />
        </summary>
        <p className={styles.hint} data-testid="category-shop-strip-hint">
          {view.hint}
        </p>
        <ul className={styles.list}>
          {view.cards.map((card) => (
            <li key={card.key} className={styles.item}>
              <a
                href={card.href}
                className={styles.card}
                aria-label={card.ariaLabel}
                aria-current={card.chosen ? 'true' : undefined}
                data-chosen={card.chosen ? 'true' : 'false'}
                data-shop={card.key}
                data-testid="category-shop-card"
              >
                <span className={styles.tile} aria-hidden="true">
                  {card.initials}
                </span>
                <span className={styles.name}>{card.name}</span>
                <span className={styles.count}>
                  {card.chosen ? <span className={styles.check} aria-hidden="true" /> : null}
                  {card.products}
                </span>
                {card.wins === null ? null : (
                  <span
                    className={styles.wins}
                    data-top={card.wins.top ? 'true' : 'false'}
                    data-testid="category-shop-card-wins"
                  >
                    {card.wins.text}
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
