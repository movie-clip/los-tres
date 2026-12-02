import type { ReactNode } from 'react';

import styles from './CategoryResultsPanel.module.css';

export type CategoryResultsPanelProps = {
  /** Finished count text, for example "12 productos", or a CountsLine. It is the data-testid="category-summary" line. */
  count: ReactNode;
  /** The sort control. Null when there is nothing to sort (no results). */
  sort: ReactNode | null;
};

/**
 * The white card above the list: the count and the sort control, nothing else
 * (the brand options live in the filter panel, S17.1). Below 64rem the sort sits
 * under the count; from 64rem the count is on the left and the sort on the
 * right. Slots are finished elements; the card decides only the layout.
 */
export function CategoryResultsPanel({ count, sort }: CategoryResultsPanelProps) {
  return (
    <section className={styles.panel} data-testid="category-panel">
      <div className={styles.bar}>
        <p className={styles.count} data-testid="category-summary">
          {count}
        </p>
        {sort}
      </div>
    </section>
  );
}
