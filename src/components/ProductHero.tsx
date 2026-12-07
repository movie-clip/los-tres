import type { ReactNode } from 'react';

import type { IllustrationKey } from './CategoryIllustration';
import { ImagePlaceholder } from './ImagePlaceholder';
import { ProductAttributes, type ProductAttributeRow } from './ProductAttributes';
import styles from './ProductHero.module.css';

/**
 * One tag of the card (S19.13), finished by the page. `fits` is the green compatible
 * tag (the component draws its check mark), `plain` an engine-oil value, `price` the
 * per-litre figure. `spoken`, when set, is read in place of the visible text.
 */
export type ProductTag = {
  key: string;
  text: string;
  spoken: string | null;
  tone: 'fits' | 'plain' | 'price';
};

export type ProductHeroProps = {
  title: string;
  /** Null renders no brand line. */
  brand: string | null;
  imageLabel: string;
  /** The product's category drawing: its own, or the generic one. */
  illustration: IllustrationKey;
  /** The tag list and its accessible name; null draws no list. */
  tags: { label: string; items: ProductTag[] } | null;
  /** The facts, in display order; empty draws no facts and no disclosure. */
  facts: ProductAttributeRow[];
  /** Product.factsShow and Product.factsHide: the compact disclosure's two labels. */
  factsToggle: { show: string; hide: string };
};

/** The price inside the "Desde" fact: ink and bold, like every price. */
export function FactPrice({ children }: { children: ReactNode }) {
  return <strong className={styles.factPrice}>{children}</strong>;
}

const TONE_CLASS: Record<ProductTag['tone'], string> = {
  fits: styles.fits,
  plain: '',
  price: styles.priceTag,
};

function Tag({ tag }: { tag: ProductTag }) {
  const tone = TONE_CLASS[tag.tone];
  return (
    <li className={tone === '' ? styles.tag : `${styles.tag} ${tone}`} data-testid="product-tag" data-tag={tag.key}>
      {tag.tone === 'fits' ? (
        <span className={styles.check} aria-hidden="true">
          ✓
        </span>
      ) : null}
      {tag.spoken === null ? (
        tag.text
      ) : (
        <>
          <span aria-hidden="true">{tag.text}</span>
          <span className={styles.hidden}>{tag.spoken}</span>
        </>
      )}
    </li>
  );
}

/**
 * The product card (S19.13): image, brand, title, tags, then the facts. The wide form
 * lists the facts; the compact form (56.25rem and narrower) puts the same list behind
 * one native disclosure. Each form is not drawn in the other's range, so only one is
 * read. Display strings only: the page builds every tag and fact.
 */
export function ProductHero({ title, brand, imageLabel, illustration, tags, facts, factsToggle }: ProductHeroProps) {
  return (
    <section className={styles.card} data-testid="product-card">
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
          {tags !== null ? (
            <ul className={styles.tags} aria-label={tags.label} data-testid="product-tags">
              {tags.items.map((tag) => (
                <Tag key={tag.key} tag={tag} />
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      {facts.length > 0 ? (
        <div className={styles.facts}>
          <ProductAttributes rows={facts} />
        </div>
      ) : null}
      {facts.length > 0 ? (
        <details className={styles.disclosure}>
          <summary className={styles.summary} data-testid="product-facts-toggle">
            <span className={styles.showLabel}>{factsToggle.show}</span>
            <span className={styles.hideLabel}>{factsToggle.hide}</span>
            <span className={styles.chevron} aria-hidden="true" />
          </summary>
          <div className={styles.disclosureBody}>
            <ProductAttributes rows={facts} />
          </div>
        </details>
      ) : null}
    </section>
  );
}
