import { useId } from 'react';

import { CategoryIllustration, type IllustrationKey } from './CategoryIllustration';
import { FitMark, type FitMarkKind } from './FitMark';
import styles from './ProductCard.module.css';

/** One tag of an engine-oil row (S17.2). Display strings only. */
export type ProductCardTag = {
  key: 'viscosity' | 'volume' | 'acea';
  /** Finished text: '5W-30', '4 L', 'ACEA A3/B4, A5/B5, C2'. */
  text: string;
  /** The "+N" of a long ACEA list: visible text '+2' (aria-hidden) and its spoken twin 'y 2 normas más'. Null otherwise. */
  more: { text: string; spoken: string } | null;
};

export type ProductCardProps = {
  /** Relative path /producto/<slug>. Never a shop or /go link: a card has one link. */
  href: string;
  title: string;
  /** Left out entirely when null: no placeholder, no empty line. */
  brand: string | null;
  /** The spec line, for example "Ref. OC-1234". Left out entirely when null. */
  spec: string | null;
  /** The "Desde" label. Null when the product has one shop. */
  priceFrom: string | null;
  /** Formatted lowest price, IVA included, for example "11,49 €". */
  price: string;
  /** Formatted shop count, for example "2 tiendas". */
  shopCount: string;
  /** The product's own leaf category drawing. Null renders the same tile, empty. */
  illustration: IllustrationKey | null;
  /**
   * The fit mark under the spec line, with its finished words. Null or omitted for no mark:
   * no car, or a card with no compatibility data.
   */
  fit?: { kind: FitMarkKind; label: string } | null;
  /**
   * The title's heading level: 3 when the card sits inside a listing group (h1, h2 group
   * heading, h3 title), 2 otherwise, which is the default.
   */
  headingLevel?: 2 | 3;
  /**
   * The engine-oil tag line (S17.2): a list named by `label`, items in the order viscosity,
   * volume, ACEA, length 1 to 3. Null or omitted: no tag line, and the row is as before.
   */
  tags?: { label: string; items: ProductCardTag[] } | null;
  /**
   * The per-litre line under the price (S17.2): `text` '7,37 €/L' is shown and hidden from
   * assistive technology, `spoken` '7,37 € por litro' is visually hidden. Null or omitted: no line.
   */
  perLitre?: { text: string; spoken: string } | null;
};

/**
 * One product in a listing. Display strings only. The title link is stretched
 * over the whole card, so the card is a single tab stop. The price is a span,
 * never a paragraph (the .page p rule in globals.css would recolour it).
 * Reading order: drawing, brand, title, spec line, tags, fit mark, price group
 * ("Desde", price, per-litre), shop chip. The title link is described by the
 * mark, so a screen reader hears both. The tags and the per-litre are static
 * text, never a link or a tab stop (S17.2).
 */
export function ProductCard({
  href,
  title,
  brand,
  spec,
  priceFrom,
  price,
  shopCount,
  illustration,
  fit = null,
  headingLevel = 2,
  tags = null,
  perLitre = null,
}: ProductCardProps) {
  const markId = useId();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const specLine =
    spec !== null ? (
      <span className={styles.spec} data-testid="card-spec">
        {spec}
      </span>
    ) : null;
  const tagList =
    tags === null || tags.items.length === 0 ? null : (
      <ul className={styles.tags} aria-label={tags.label} data-testid="card-tags">
        {tags.items.map((tag) => (
          <li key={tag.key} className={styles.tag} data-tag={tag.key} data-testid="card-tag">
            {tag.text}
            {tag.more === null ? null : (
              <>
                {' '}
                <span aria-hidden="true">{tag.more.text}</span>
                <span className={styles.hidden}>{tag.more.spoken}</span>
              </>
            )}
          </li>
        ))}
      </ul>
    );
  return (
    <li className={styles.card} data-testid="category-card">
      <div className={styles.head}>
        <span className={styles.tile} aria-hidden="true" data-testid="card-tile">
          {illustration ? <CategoryIllustration illustration={illustration} /> : null}
        </span>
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
              aria-describedby={fit === null ? undefined : markId}
              data-testid="card-title"
            >
              {title}
            </a>
          </Heading>
          {/* With tags, the spec line and the tags share one line from 40rem; without, the markup is as before. */}
          {tagList === null ? (
            specLine
          ) : (
            <div className={styles.specLine}>
              {specLine}
              {tagList}
            </div>
          )}
          {fit === null ? null : <FitMark kind={fit.kind} label={fit.label} id={markId} />}
        </div>
      </div>
      <div className={styles.footer}>
        <span className={styles.priceGroup}>
          {priceFrom !== null ? (
            <span className={styles.from} data-testid="card-price-from">
              {priceFrom}
            </span>
          ) : null}
          <span className={styles.price} data-testid="card-price">
            {price}
          </span>
          {perLitre === null ? null : (
            <span className={styles.perLitre} data-testid="card-price-per-litre">
              <span aria-hidden="true">{perLitre.text}</span>
              <span className={styles.hidden}>{perLitre.spoken}</span>
            </span>
          )}
        </span>
        <span className={styles.shops} data-testid="card-shop-count">
          {shopCount}
        </span>
      </div>
    </li>
  );
}
