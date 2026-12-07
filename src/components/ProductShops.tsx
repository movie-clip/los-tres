import { useId, type ReactNode } from 'react';

import styles from './ProductShops.module.css';
import { ShopLine, type ShopLineProps } from './ShopLine';

export type ProductShopsProps = {
  /** Product.offersHeading. */
  heading: string;
  /** Product.shopCount: distinct shops, not lines. */
  count: string;
  /** The spread sentence (its amount drawn by SpreadAmount), the same-price sentence, or nothing. */
  spread: { kind: 'amount'; text: ReactNode } | { kind: 'same'; text: string } | null;
  /** Already in display order, cheapest first; the component never sorts. Each is size 'large'. */
  lines: ShopLineProps[];
  /** Product.note, with the oldest price's age. */
  note: string;
};

/** The spread's amount: green and bold (the saving is good news). */
export function SpreadAmount({ children }: { children: ReactNode }) {
  return <strong className={styles.amount}>{children}</strong>;
}

/**
 * Where to buy (S19.13): the title with the shop count, the spread line or the same-price sentence, the shop
 * lines and the note. Display strings only. The optional sentences are sibling conditionals at fixed places.
 */
export function ProductShops({ heading, count, spread, lines, note }: ProductShopsProps) {
  const headingId = useId();
  return (
    <section className={styles.block} aria-labelledby={headingId} data-testid="shops">
      <div className={styles.head}>
        <h2 id={headingId} className={styles.heading}>
          {heading}
        </h2>
        <span className={styles.count} data-testid="shops-count">
          {count}
        </span>
      </div>
      {spread !== null && spread.kind === 'amount' ? (
        <p className={styles.spread} data-testid="shops-spread" data-kind="amount">
          {spread.text}
        </p>
      ) : null}
      {spread !== null && spread.kind === 'same' ? (
        <p className={styles.same} data-testid="shops-spread" data-kind="same">
          {spread.text}
        </p>
      ) : null}
      <ol className={styles.list}>
        {lines.map((line) => (
          <li key={line.link.href} className={styles.row} data-testid="offer-row">
            <ShopLine {...line} />
          </li>
        ))}
      </ol>
      <p className={styles.note} data-testid="shops-note">
        {note}
      </p>
    </section>
  );
}
