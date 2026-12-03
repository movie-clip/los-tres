import type { IllustrationKey } from './CategoryIllustration';
import { ImagePlaceholder } from './ImagePlaceholder';
import styles from './ProductHero.module.css';

export type ProductDetail = {
  /** Already-translated label, for example "Referencia". */
  label: string;
  value: string;
};

export type ProductHeroProps = {
  title: string;
  /** Null renders no brand line. */
  brand: string | null;
  imageLabel: string;
  /** The product's own leaf category drawing; null keeps the plain grey square. */
  illustration: IllustrationKey | null;
  /** Only the details that exist: a missing one is left out by the caller. Empty renders no list. */
  details: ProductDetail[];
  /** "Desde", or null when fewer than two shops sell the product. */
  priceLabel: string | null;
  /** Formatted lowest price, IVA included, for example "10,49 €". */
  price: string;
  /**
   * How the shops are written (S17.3, D-16): `chip` is the one-shop chip in the price
   * row ("1 tienda"); `line` is the summary line under the price group, for two or more
   * shops ("2 tiendas, hasta 1,50 € de diferencia" or "…, todas al mismo precio"),
   * and then no chip is drawn. Never both, never neither.
   */
  shops: { kind: 'chip'; text: string } | { kind: 'line'; text: string };
  /** "Precios con IVA incluido." The only place the page says it. */
  vatNote: string;
  /**
   * The per-litre of the lowest price (S17.2), under the price and above the VAT note:
   * `text` '7,37 €/L' is shown and hidden from assistive technology, `spoken` '7,37 € por
   * litro' is visually hidden. Null or omitted: no line and no gap.
   */
  perLitre?: { text: string; spoken: string } | null;
  /**
   * Beside the engine-oil card (S17.3, D-20, D-26): from 64rem the hero keeps its
   * stacked form instead of three columns. Below 64rem it changes nothing. Default false.
   */
  stackOnWide?: boolean;
};

/**
 * What identifies the product and its headline price: image, brand line,
 * title, identifying details, lowest price, its per-litre figure when there is
 * one, the one-shop chip or the shops summary line, and the VAT note.
 * Display strings only; the page formats the price and picks the label.
 */
export function ProductHero({
  title,
  brand,
  imageLabel,
  illustration,
  details,
  priceLabel,
  price,
  shops,
  vatNote,
  perLitre = null,
  stackOnWide = false,
}: ProductHeroProps) {
  return (
    <section className={stackOnWide ? `${styles.hero} ${styles.stackOnWide}` : styles.hero}>
      <div className={styles.head}>
        <div className={styles.image}>
          <ImagePlaceholder label={imageLabel} illustration={illustration} />
        </div>
        <div className={styles.titleBlock}>
          {brand !== null ? (
            <span className={styles.brand} data-testid="product-brand">
              {brand}
            </span>
          ) : null}
          <h1 className={styles.title}>{title}</h1>
        </div>
        {details.length > 0 ? (
          <dl className={styles.details}>
            {details.map((detail) => (
              <div key={detail.label} className={styles.row}>
                <dt className={styles.term}>{detail.label}</dt>
                <dd className={styles.value}>{detail.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <div className={styles.summary}>
        <div className={styles.priceRow}>
          <div className={styles.priceGroup}>
            {priceLabel !== null ? <span className={styles.from}>{priceLabel}</span> : null}
            <span className={styles.price} data-testid="product-price">
              {price}
            </span>
            {perLitre === null ? null : (
              <span className={styles.perLitre} data-testid="product-price-per-litre">
                <span aria-hidden="true">{perLitre.text}</span>
                <span className={styles.hidden}>{perLitre.spoken}</span>
              </span>
            )}
          </div>
          {shops.kind === 'chip' ? (
            <span className={styles.shops} data-testid="shop-count">
              {shops.text}
            </span>
          ) : null}
        </div>
        {shops.kind === 'line' ? (
          <p className={styles.shopLine} data-testid="shop-line">
            {shops.text}
          </p>
        ) : null}
        <p className={styles.vat}>{vatNote}</p>
      </div>
    </section>
  );
}
