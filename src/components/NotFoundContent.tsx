import { getTranslations } from 'next-intl/server';

import { getBrowsePanel } from '@/server/catalogue/browse-tree';
import { SEARCH_PATH, withCar } from '@/server/catalogue/paths';

import { BrowseCategories } from './BrowseCategories';
import { browseCategoriesView } from './browse-categories-copy';
import { EmptyDrawing } from './EmptyDrawing';
import styles from './NotFoundContent.module.css';
import { SearchForm } from './SearchForm';

/**
 * The body of the public 404 (S20.8): the drawing, the heading, one sentence that names no
 * cause, the search box, the way home, then the public categories. No chrome, so
 * (public)/not-found.tsx renders it inside the layout's chrome and the root not-found.tsx
 * wraps it in PublicChrome. It takes the car slug only, nothing from the address, so a
 * wrong address and any product or category that is not public answer the same page
 * (guardrails 1 and 2, D-M). Every link is a plain anchor carrying the car (S5.7, D8).
 */
export async function NotFoundContent({ carSlug }: { carSlug: string | null }) {
  const [t, tSearch, tHome, tEmpty, panel] = await Promise.all([
    getTranslations('NotFound'),
    getTranslations('Search'),
    getTranslations('Home'),
    getTranslations('Empty'),
    getBrowsePanel(),
  ]);
  return (
    <main className="page">
      <div className={styles.hero}>
        <EmptyDrawing kind="not-found" size="hero" />
        <h1 className={styles.heading}>{t('heading')}</h1>
        <p className={styles.body}>{t('body')}</p>
        <div className={styles.search}>
          <SearchForm
            variant="hero"
            action={SEARCH_PATH}
            formLabel={tSearch('formLabel')}
            fieldLabel={tSearch('fieldLabel')}
            button={tSearch('button')}
            hint={tSearch('hint')}
            value={null}
            car={carSlug}
            placeholder={tHome('searchPlaceholder')}
            live={null}
          />
        </div>
        <p className={styles.body}>
          <a href={withCar('/', carSlug)} className={styles.home}>
            {t('backHome')}
          </a>
        </p>
      </div>
      {panel === null ? null : (
        <BrowseCategories {...browseCategoriesView({ home: tHome, empty: tEmpty }, panel, carSlug)} />
      )}
    </main>
  );
}
