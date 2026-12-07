import styles from './Breadcrumb.module.css';

export type BreadcrumbItem = {
  /** Display text, for example a category name. */
  name: string;
  /** Relative path the crumb links to. */
  href: string;
};

export type BreadcrumbProps = {
  /** Already-translated accessible name of the nav. */
  label: string;
  /** Root first. The current page is not listed here. */
  items: BreadcrumbItem[];
  /**
   * The current page, drawn last as plain text marked `aria-current="page"` (S19.13, the
   * product page; S19.5, the category pages). Omitted: no current crumb.
   */
  current?: string;
};

/**
 * A trail of links, root first, then the current page as text when given. Display
 * strings only. The separator is a drawn chevron on the stylesheet side, so it is
 * not in the DOM or read aloud. Renders nothing when there is nothing to draw.
 */
export function Breadcrumb({ label, items, current }: BreadcrumbProps) {
  if (items.length === 0 && current === undefined) return null;
  return (
    <nav aria-label={label} className={styles.nav} data-testid="breadcrumb">
      <ol className={styles.list}>
        {items.map((item) => (
          <li key={item.href} className={styles.item}>
            <a href={item.href} className={styles.link}>
              {item.name}
            </a>
          </li>
        ))}
        {current !== undefined ? (
          <li className={styles.item}>
            <span className={styles.current} aria-current="page">
              {current}
            </span>
          </li>
        ) : null}
      </ol>
    </nav>
  );
}
