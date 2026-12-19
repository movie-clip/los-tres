import styles from './ProductTitle.module.css';

export type ProductTitleProps = {
  title: string;
  /** Null draws no brand line, so no empty line sits above the name. */
  brand: string | null;
};

/**
 * The product page's title block (US-20.7): the brand above the page's one h1, the first
 * element under the breadcrumb, above both columns. Display strings only.
 */
export function ProductTitle({ title, brand }: ProductTitleProps) {
  return (
    <div className={styles.block} data-testid="product-title">
      {brand !== null ? (
        <span className={styles.brand} data-testid="product-brand">
          {brand}
        </span>
      ) : null}
      <h1 className={styles.title}>{title}</h1>
    </div>
  );
}
