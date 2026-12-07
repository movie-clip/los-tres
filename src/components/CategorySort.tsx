import styles from './CategorySort.module.css';

export type CategorySortOption = {
  /** The public URL value of the sort, for example "precio-litro"; also `data-sort`. */
  key: string;
  /** The listing with that sort, the brand, the attributes and the car kept, and no page. Finished. */
  href: string;
  /** Already translated, for example "Menor precio". */
  label: string;
  /** True for the sort the list is in now. */
  current: boolean;
};

export type CategorySortProps = {
  /** The group's name, for example "Ordenar por". Not drawn. */
  label: string;
  /** One per sort the category offers, in the loader's order. */
  options: CategorySortOption[];
};

/**
 * The sort switch (S19.5, row A-4): a group of plain links styled as a segmented
 * switch. Pressing one loads the listing in that order; no form, no field, no
 * script. The chosen one is ink-filled, carries a check and `aria-current`.
 * Display strings and hrefs only.
 */
export function CategorySort({ label, options }: CategorySortProps) {
  return (
    <div role="group" aria-label={label} className={styles.switch} data-testid="category-sort">
      <ul className={styles.list}>
        {options.map((option) => (
          <li key={option.key} className={styles.item}>
            <a
              href={option.href}
              className={styles.segment}
              data-testid="category-sort-option"
              data-sort={option.key}
              aria-current={option.current ? 'true' : undefined}
            >
              {option.current ? <span className={styles.check} aria-hidden="true" /> : null}
              {option.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
