import { CategoryIllustration, GENERIC_ILLUSTRATION } from './CategoryIllustration';
import styles from './BrowseCategories.module.css';
import type { HomeDepartment } from './HomeDepartments';

export type BrowseCategoriesProps = {
  /** Empty.browseHeading, the h2 that names the panel. */
  heading: string;
  /** 1 to 3 groups in tree order, hrefs finished with the car. */
  groups: HomeDepartment[];
  /** "Ver todo el catálogo" to the home, only when the tree held more than 3 groups. */
  more: { href: string; label: string } | null;
};

const HEADING_ID = 'browse-categories-heading';

/**
 * The public categories on the empty pages (S20.8): one panel, one row per group (the head
 * links to the group page, the chips to its categories). Always the generic drawing; display
 * strings only, plain anchors, no script. The page never renders it for a null panel.
 */
export function BrowseCategories({ heading, groups, more }: BrowseCategoriesProps) {
  return (
    <section className={styles.panel} aria-labelledby={HEADING_ID} data-testid="browse-categories">
      <h2 id={HEADING_ID} className={styles.heading}>
        {heading}
      </h2>
      <ul className={styles.rows}>
        {groups.map(({ key, href, name, count, chipsLabel, chips }) => (
          <li key={key} className={styles.row}>
            <a href={href} className={styles.head} data-testid="browse-group-link">
              <span className={styles.art} aria-hidden="true">
                <CategoryIllustration illustration={GENERIC_ILLUSTRATION} />
              </span>
              <h3 className={styles.name}>{name}</h3>
              <span className={styles.count}>{count}</span>
            </a>
            {chips.length === 0 ? null : (
              <ul className={styles.chips} aria-label={chipsLabel}>
                {chips.map((chip) => (
                  <li key={chip.key} className={styles.chipItem}>
                    <a href={chip.href} className={styles.chip} data-testid="browse-chip">
                      {chip.name}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {more === null ? null : (
        <p className={styles.more}>
          <a href={more.href} className={styles.all} data-testid="browse-all">
            {more.label}
          </a>
        </p>
      )}
    </section>
  );
}
