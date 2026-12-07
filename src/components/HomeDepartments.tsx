import { CategoryIllustration, GENERIC_ILLUSTRATION } from './CategoryIllustration';
import styles from './HomeDepartments.module.css';

export type HomeDepartment = {
  /** The group slug: a stable React key, never shown. */
  key: string;
  /** The group page, finished, with the car kept. */
  href: string;
  /** The group's name as stored. */
  name: string;
  /** Finished count text, for example "640 productos". */
  count: string;
  /** Finished accessible name of the chip list, "Categorías de {name}". */
  chipsLabel: string;
  /** The group's categories with a public product, in the order read; empty draws the head alone. */
  chips: { key: string; href: string; name: string }[];
};

export type HomeDepartmentsProps = {
  /** The id of the heading that names the list. */
  labelledBy: string;
  /** Already filtered and in display order. The component never sorts. */
  departments: HomeDepartment[];
};

/**
 * The home catalogue (S19.3): one card per department of the admin's tree. The head is one
 * link to the group page (the drawing, the name as an h3, the count, a chevron); the chips
 * under it link to its categories. Every card draws the generic drawing: the component takes
 * no drawing, so no caller can derive one from a group's address (AC 29). Display strings
 * only, plain anchors, no script.
 */
export function HomeDepartments({ labelledBy, departments }: HomeDepartmentsProps) {
  return (
    <ul className={styles.grid} aria-labelledby={labelledBy} data-testid="home-catalogue">
      {departments.map(({ key, href, name, count, chipsLabel, chips }) => (
        <li key={key} className={styles.card} data-testid="home-department">
          <a href={href} className={styles.head} data-testid="home-department-link">
            <span className={styles.art} aria-hidden="true">
              <CategoryIllustration illustration={GENERIC_ILLUSTRATION} />
            </span>
            <h3 className={styles.name}>{name}</h3>
            <span className={styles.count} data-testid="home-department-count">
              {count}
            </span>
          </a>
          {chips.length === 0 ? null : (
            <ul className={styles.chips} aria-label={chipsLabel}>
              {chips.map((chip) => (
                <li key={chip.key} className={styles.chipItem}>
                  <a href={chip.href} className={styles.chip} data-testid="home-department-chip">
                    {chip.name}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
