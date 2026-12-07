import type { ReactNode } from 'react';

import styles from './CategoryToolbar.module.css';

/** The toolbar's id: the sort scroll script finds the row it scrolls by it. One toolbar per page. */
export const CATEGORY_TOOLBAR_ID = 'category-toolbar';

export type CategoryToolbarProps = {
  /** The "Filtros" button below 64rem (S19.5 T19.5.4). Null: none. */
  filters: ReactNode | null;
  /** The sort switch. Null when there is nothing to sort. */
  sort: ReactNode | null;
  /** The plain count, for example "9 productos · IVA incl.". Null with a car or no result. */
  count: string | null;
};

/**
 * The flat toolbar above the list (S19.5, row A-5): the filters button, the sort
 * switch and the count in one wrapping row on the canvas, the count at the end.
 * Below 40rem the row scrolls sideways and the count is not drawn. Nothing at
 * all when every slot is null. With the filters button alone (no result) it is
 * not drawn from 64rem, where the column carries the filters. Slots are finished
 * elements; it decides layout.
 */
export function CategoryToolbar({ filters, sort, count }: CategoryToolbarProps) {
  if (filters === null && sort === null && count === null) return null;
  const filtersOnly = sort === null && count === null;
  return (
    <div
      id={CATEGORY_TOOLBAR_ID}
      className={filtersOnly ? `${styles.toolbar} ${styles.filtersOnly}` : styles.toolbar}
      data-testid="category-toolbar"
    >
      {filters}
      {sort}
      {count === null ? null : (
        <p className={styles.count} data-testid="category-summary">
          {count}
        </p>
      )}
    </div>
  );
}
