import type { FilterRemoveView } from './CategoryFilters';
import styles from './FilterNoMatchList.module.css';

/**
 * The removal links of the filter-empty card (S20.8 AC 19, 25): one per strip chip, from two on. The visible text is
 * the chip's spoken name ("Quitar filtro: {group} {value}"), so seen and spoken agree with no aria-label.
 */
export function FilterNoMatchList({ links }: { links: readonly FilterRemoveView[] }) {
  if (links.length === 0) return null;
  return (
    <ul className={styles.list} data-testid="filter-empty-removals">
      {links.map((link) => (
        <li key={link.key} className={styles.item}>
          <a href={link.href} className={styles.link} data-testid="filter-empty-remove">
            {link.ariaLabel}
          </a>
        </li>
      ))}
    </ul>
  );
}
