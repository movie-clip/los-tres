import styles from './SiteFooter.module.css';

export type FooterLink = {
  /** A same-origin path, for example /aviso-legal. */
  href: string;
  /** Link text, already translated. */
  label: string;
};

export type SiteFooterProps = {
  siteName: string;
  /** What the site is, in one line. */
  about: string;
  /** Every public group with its public categories, in tree order. No group draws no category list at all. */
  categories: { label: string; groups: (FooterLink & { categories: FooterLink[] })[] };
  /** The legal links. */
  info: { label: string; links: FooterLink[] };
  /** The finished last line, its year included. */
  copyright: string;
};

function Links({ links, className }: { links: FooterLink[]; className: string }) {
  return (
    <ul className={className}>
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} className={styles.link}>
            {link.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * The footer of every public page (S20.3): what the site is, the public categories, the legal
 * links and the year. Plain anchors (never next/link, so nothing is prefetched); no heading, and
 * no script. The two navigations are named by `aria-label`.
 */
export function SiteFooter({ siteName, about, categories, info, copyright }: SiteFooterProps) {
  const hasCategories = categories.groups.length > 0;
  return (
    <footer className={styles.footer}>
      <div className={hasCategories ? `${styles.inner} ${styles.withCategories}` : styles.inner}>
        <div>
          <p className={styles.name}>{siteName}</p>
          <p className={styles.about}>{about}</p>
        </div>
        {hasCategories ? (
          <nav className={styles.categories} aria-label={categories.label}>
            <ul className={styles.groups}>
              {categories.groups.map((group) => (
                <li key={group.href}>
                  <a href={group.href} className={`${styles.link} ${styles.group}`}>
                    {group.label}
                  </a>
                  {group.categories.length === 0 ? null : (
                    <Links links={group.categories} className={styles.children} />
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <div className={styles.bottom}>
          <nav aria-label={info.label}>
            <Links links={info.links} className={styles.info} />
          </nav>
          <p className={styles.copyright}>{copyright}</p>
        </div>
      </div>
    </footer>
  );
}
