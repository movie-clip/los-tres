import { GoLink } from './GoLink';
import styles from './ShopLine.module.css';

/** 'large' on the product page (S19.13); 'compact' in the category card's shops part (S19.6), its own rule set. */
export type ShopLineSize = 'large' | 'compact';
export type ShopLineEmphasis = 'best' | 'lowest' | 'regular';

export type ShopLineProps = {
  size: ShopLineSize;
  /** The page decides it (the server's best flag, or a cents compare); the line never compares prices. */
  emphasis: ShopLineEmphasis;
  /** Whole; wraps, never truncated. */
  shopName: string;
  /** The tile's text, already worked out; the tile is hidden from assistive technology. */
  initials: string;
  /** formatEuroCents text. */
  price: string;
  /** Rendered only as the value of the price's data element. */
  priceCents: number;
  /** "+3,35 €" (hidden) and its spoken twin; null on a line at the lowest price. */
  difference: { text: string; spoken: string } | null;
  /** "Más barata"; drawn only when emphasis is 'best'. */
  tagLabel: string;
  link: { href: string; accessibleName: string; label: string };
  /** Set by the page on the first best line only (T19.13.3). */
  id?: string;
};

/**
 * One shop line (S19.13, AC 53): tile, name with the tag, price with the difference under it, and one /go
 * anchor. Every size-dependent value sits in `[data-size]` rules of the module; the markup, the anchor, the
 * emphasis rules, the tag and the tile colours are shared by every size.
 */
export function ShopLine({
  size,
  emphasis,
  shopName,
  initials,
  price,
  priceCents,
  difference,
  tagLabel,
  link,
  id,
}: ShopLineProps) {
  return (
    <div className={styles.line} data-size={size} data-emphasis={emphasis} id={id}>
      <span className={styles.tile} aria-hidden="true" data-testid="offer-tile">
        {initials}
      </span>
      <span className={styles.shop}>
        <span className={styles.name} data-testid="offer-shop">
          {shopName}
        </span>
        {emphasis === 'best' ? (
          <span className={styles.tag} data-testid="best-price">
            {tagLabel}
          </span>
        ) : null}
      </span>
      <span className={styles.amount}>
        <data className={styles.price} value={priceCents} data-testid="offer-price">
          {price}
        </data>
        {difference !== null ? (
          <span className={styles.difference} data-testid="offer-difference">
            <span aria-hidden="true">{difference.text}</span>
            <span className={styles.hidden}>{difference.spoken}</span>
          </span>
        ) : null}
      </span>
      <GoLink
        href={link.href}
        accessibleName={link.accessibleName}
        label={link.label}
        className={styles.go}
        labelClassName={styles.label}
        testId="offer-go"
      />
    </div>
  );
}
