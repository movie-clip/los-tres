import { useId, type ReactNode } from 'react';

import { CategoryIllustration, type IllustrationKey } from './CategoryIllustration';
import { FitMark, type FitMarkKind } from './FitMark';
import styles from './ListingCard.module.css';
import { ShopLine, type ShopLineProps } from './ShopLine';

/** The lines drawn before the "Ver N más" control; the rest sit inside it, in the same order (S17.11 AC 2, 3). */
export const CARD_LINES_SHOWN = 2;

/**
 * The fewest lines the control may hold (S17.11 AC 1): a card whose fold would hide one line draws that line
 * instead, so a card of three lines draws all three and "Ver 1 más" never appears.
 */
export const CARD_FOLD_MIN = 2;

/** The lines left inside the control, or 0 when the card draws every line and no control. */
export function linesFolded(lines: number): number {
  const left = lines - CARD_LINES_SHOWN;
  return left >= CARD_FOLD_MIN ? left : 0;
}

/** A visible text hidden from assistive technology, and the words read in its place. */
export type ListingCardLabel = { text: string; spoken: string };

/**
 * One tag of the product part (S19.6 AC 10), in the fixed order best-per-litre, fit, viscosity, volume, acea,
 * per-litre. Display strings only.
 */
export type ListingCardTag =
  | ({ key: 'best-per-litre' } & ListingCardLabel)
  | { key: 'fit'; kind: FitMarkKind; label: string }
  | { key: 'viscosity' | 'volume' | 'acea'; text: string; more: ListingCardLabel | null }
  | ({ key: 'per-litre' } & ListingCardLabel);

export type ListingCardShops = {
  /** Product.shopCount: distinct shops, not lines. Names the list. */
  count: string;
  /** "· 2 ocultas por filtros", after the count; null when the shop filter hides no shop (S19.12 AC 28). */
  hidden: string | null;
  /** Every shown line, in display order, each size 'compact'. The component never sorts. */
  lines: ShopLineProps[];
  /** The control's two states; null iff linesFolded(lines.length) is 0 (the fold rule). */
  more: { closed: ListingCardLabel; open: ListingCardLabel } | null;
  /**
   * One foot at most (S19.12 AC 33): the hidden cheapest shop and its price, the same-price sentence, the saving,
   * or nothing.
   */
  foot: { kind: 'saving' | 'same' | 'cheapest-hidden'; text: string } | null;
};

export type ListingCardProps = {
  /** /producto/<slug> with the car; the name and the hidden image link to it. Never a /go link. */
  href: string;
  title: string;
  /** Left out entirely when null. */
  brand: string | null;
  /** "Ref. OC-1234"; left out entirely when null. */
  spec: string | null;
  /** The product's category drawing, never an empty tile. */
  illustration: IllustrationKey;
  /** 3 inside a listing group, 2 otherwise. */
  headingLevel: 2 | 3;
  /** The tag list named by `label`; null draws no list and no gap. */
  tags: { label: string; items: ListingCardTag[] } | null;
  shops: ListingCardShops;
  /**
   * S19.7, S17.10: the compare tick, at the end of the shops header. Only the category page passes it, built there, so
   * this file imports no client module and the group and search routes carry no compare script (AC 9, 10; CR-1).
   */
  compareTick?: ReactNode;
};

function Twin({ label }: { label: ListingCardLabel }) {
  return (
    <>
      <span aria-hidden="true">{label.text}</span>
      <span className={styles.hidden}>{label.spoken}</span>
    </>
  );
}

function ShopRows({ lines }: { lines: ShopLineProps[] }) {
  return lines.map((line) => (
    <li key={line.link.href} className={styles.row} data-testid="offer-row">
      <ShopLine {...line} />
    </li>
  ));
}

/**
 * One product of a listing (S19.6): a panel of two parts, the product (image and name, the two links to the
 * product page) and its shops (every public line, each with its one /go anchor). The panel is no link and has
 * no stretched link, no hover fill and no client script: "Ver N más" is a native details. Display strings only;
 * the optional parts are sibling conditionals at fixed places.
 */
export function ListingCard({
  href,
  title,
  brand,
  spec,
  illustration,
  headingLevel,
  tags,
  shops,
  compareTick,
}: ListingCardProps) {
  const countId = useId();
  const markId = useId();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const hasFit = tags !== null && tags.items.some((tag) => tag.key === 'fit');
  const folded = shops.more === null ? 0 : linesFolded(shops.lines.length);
  const shown = folded === 0 ? shops.lines : shops.lines.slice(0, CARD_LINES_SHOWN);
  const rest = folded === 0 ? [] : shops.lines.slice(CARD_LINES_SHOWN);
  return (
    <li className={styles.card} data-testid="category-card">
      <div className={styles.product}>
        <div className={styles.head}>
          <a href={href} className={styles.image} tabIndex={-1} aria-hidden="true">
            <span className={styles.well} data-testid="card-tile">
              <CategoryIllustration illustration={illustration} />
            </span>
          </a>
          <div className={styles.text}>
            {brand !== null ? (
              <span className={styles.brand} data-testid="card-brand">
                {brand}
              </span>
            ) : null}
            <Heading className={styles.title}>
              <a
                href={href}
                className={styles.link}
                aria-describedby={hasFit ? markId : undefined}
                data-testid="card-title"
              >
                <span className={styles.name}>{title}</span>
              </a>
            </Heading>
            {spec !== null ? (
              <span className={styles.spec} data-testid="card-spec">
                {spec}
              </span>
            ) : null}
          </div>
        </div>
        {tags === null || tags.items.length === 0 ? null : (
          <ul className={styles.tags} aria-label={tags.label} data-testid="card-tags">
            {tags.items.map((tag) => (
              <li key={tag.key} className={styles.tag} data-tag={tag.key} data-testid="card-tag">
                {tag.key === 'fit' ? <FitMark kind={tag.kind} label={tag.label} id={markId} /> : null}
                {tag.key === 'best-per-litre' ? <Twin label={tag} /> : null}
                {tag.key === 'per-litre' ? (
                  <span data-testid="card-price-per-litre">
                    <Twin label={tag} />
                  </span>
                ) : null}
                {tag.key === 'viscosity' || tag.key === 'volume' || tag.key === 'acea' ? (
                  <>
                    {tag.text}
                    {tag.more === null ? null : (
                      <>
                        {' '}
                        <Twin label={tag.more} />
                      </>
                    )}
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={styles.shops}>
        {/* S17.10: one header row, the count first and the tick last. The tick draws nothing on the server, so
            the markup is the same with and without it (AC 10); the CSS keys the row on its presence. */}
        <div className={styles.header}>
          <p id={countId} className={styles.count} data-testid="card-shop-count">
            {shops.count}
            {shops.hidden === null ? null : (
              <>
                {' '}
                <span data-testid="card-hidden">{shops.hidden}</span>
              </>
            )}
          </p>
          {compareTick ?? null}
        </div>
        <ol className={styles.lines} aria-labelledby={countId}>
          <ShopRows lines={shown} />
        </ol>
        {shops.more === null || rest.length === 0 ? null : (
          <details className={styles.more} data-testid="card-more">
            <summary className={styles.summary}>
              <span className={styles.moreLabel}>
                <Twin label={shops.more.closed} />
              </span>
              <span className={styles.lessLabel}>
                <Twin label={shops.more.open} />
              </span>
              <span className={styles.chevron} aria-hidden="true" />
            </summary>
            <ol className={styles.rest} start={CARD_LINES_SHOWN + 1} aria-labelledby={countId}>
              <ShopRows lines={rest} />
            </ol>
          </details>
        )}
        {shops.foot === null ? null : (
          <p className={styles.foot} data-testid="card-foot" data-kind={shops.foot.kind}>
            {shops.foot.text}
          </p>
        )}
      </div>
    </li>
  );
}
