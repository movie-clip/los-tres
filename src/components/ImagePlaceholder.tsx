import { CategoryIllustration, type IllustrationKey } from './CategoryIllustration';
import styles from './ImagePlaceholder.module.css';

/**
 * The product image square. It always holds a category drawing, the
 * category's own or the generic one. The label arrives as a display string
 * and is the only thing announced.
 */
export function ImagePlaceholder({
  label,
  illustration,
}: {
  label: string;
  illustration: IllustrationKey;
}) {
  return (
    <div role="img" aria-label={label} className={styles.placeholder}>
      <CategoryIllustration illustration={illustration} />
    </div>
  );
}
