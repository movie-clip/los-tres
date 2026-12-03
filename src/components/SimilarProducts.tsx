import { useId } from 'react';

import { ProductGrid, type ProductGridItem } from './ProductGrid';
import styles from './SimilarProducts.module.css';

export type SimilarProductsProps = {
  /** Product.similarHeading, "Productos similares". */
  heading: string;
  /**
   * The rows, finished by the page in display order, never empty: the page draws no
   * block for none. Each card has headingLevel 3 (h3 under this h2) and no fit mark.
   */
  cards: ProductGridItem[];
};

/**
 * The last section of the product page (S17.3, D-10, D-22): a section named by its h2,
 * then the standard listing grid, its list named by the same heading. Display strings
 * only; no group heading and no fit mark (D-11).
 */
export function SimilarProducts({ heading, cards }: SimilarProductsProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} data-testid="similar-products">
      <h2 id={headingId} className={styles.heading}>
        {heading}
      </h2>
      <ProductGrid cards={cards} labelledBy={headingId} />
    </section>
  );
}
