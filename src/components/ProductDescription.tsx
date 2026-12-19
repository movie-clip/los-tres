import styles from './ProductDescription.module.css';

export type ProductDescriptionProps = {
  /** Already translated: Product.descriptionHeading. */
  heading: string;
  /** Plain text. Rendered as a text node, never as HTML. */
  text: string;
};

/** The longest short description, in characters once its ends are trimmed (US-20.7, D-9). */
export const SHORT_DESCRIPTION_MAX = 120;

/**
 * Whether a description is short (US-20.7 ACs 13, 15): at most SHORT_DESCRIPTION_MAX characters once its ends are
 * trimmed, and no line break inside. A short one sits in the right column under the shops; any other keeps its
 * own full-width card after the vehicle list.
 */
export function isShortDescription(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length <= SHORT_DESCRIPTION_MAX && !/[\r\n]/.test(trimmed);
}

/** The product description in its own card. Display strings only; the page renders it only when a description exists. */
export function ProductDescription({ heading, text }: ProductDescriptionProps) {
  return (
    <section className={styles.description} data-testid="product-description">
      <h2 className={styles.heading}>{heading}</h2>
      <p className={styles.text}>{text}</p>
    </section>
  );
}
