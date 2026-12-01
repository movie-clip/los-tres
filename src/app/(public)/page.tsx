import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { CarNotice } from '@/components/CarNotice';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { toIllustrationKey } from '@/components/CategoryIllustration';
import { CategoryTiles } from '@/components/CategoryTiles';
import { HomeCarAction } from '@/components/HomeCarAction';
import { HomeSteps } from '@/components/HomeSteps';
import { SearchForm } from '@/components/SearchForm';
import { getCarControlProps } from '@/app/PublicChrome';
import { getPublicOrigin } from '@/config/site';
import { getCarContext, openedWithCoche, selectedSlug } from '@/server/car/context';
import { getHomeCatalogue } from '@/server/catalogue/home-catalogue';
import { categoryPath, SEARCH_PATH, withCar } from '@/server/catalogue/paths';
import { pageSeo } from '@/server/catalogue/seo';

import styles from './page.module.css';

export const dynamic = 'force-dynamic';

// The home page is indexable unless it was opened with `coche` (S5.7); the title and
// description come from the root layout.
export async function generateMetadata(): Promise<Metadata> {
  const car = await getCarContext();
  return pageSeo(getPublicOrigin(), '/', !openedWithCoche(car));
}

export default async function HomePage() {
  // The car action reads the header's own props: one React-cached build per request (S17.4).
  const [t, tSearch, tCar, tFooter, { tree, figures }, car, carProps] = await Promise.all([
    getTranslations('Home'),
    getTranslations('Search'),
    getTranslations('Car'),
    getTranslations('Footer'),
    getHomeCatalogue(),
    getCarContext(),
    getCarControlProps(),
  ]);

  const root = tree[0];
  // What every internal link carries: the selected car, else nothing (D11).
  const slug = selectedSlug(car);
  // The figures sentence, numbers in bold; the shops part only when the read gave a figure.
  const bold = (chunks: React.ReactNode) => <strong className={styles.figure}>{chunks}</strong>;
  const figuresText =
    figures === null
      ? null
      : figures.shops === null
        ? t.rich('figuresProducts', { products: figures.products, b: bold })
        : t.rich('figuresBoth', { products: figures.products, shops: figures.shops, b: bold });

  return (
    <main>
      <section className={styles.panel} data-testid="home-panel">
        <div className={styles.panelInner}>
          {car.state === 'unrecognised' && (
            <div className={styles.notice}>
              <CarNotice text={tCar('unknownNotice')} />
            </div>
          )}
          <h1 className={styles.title}>{t('heading')}</h1>
          <p className={styles.tagline}>{t('tagline')}</p>
          {root === undefined ? null : (
            // The right column from 52rem: the search panel and the car panel in one block (D-28).
            <div className={styles.aside}>
              <SearchForm
                variant="hero"
                action={SEARCH_PATH}
                formLabel={tSearch('formLabel')}
                fieldLabel={t('searchLabel')}
                button={t('searchButton')}
                hint={t('searchHint')}
                value={null}
                car={slug}
              />
              <div className={styles.car}>
                <HomeCarAction
                  car={carProps.car}
                  options={carProps.options}
                  links={{ select: carProps.links.select, change: carProps.links.change }}
                  browseHref={carProps.car === null ? null : withCar(categoryPath(root.slug), slug)}
                  strings={{
                    label: tCar('groupLabel'),
                    select: tCar('select'),
                    change: tCar('change'),
                    changeLabel: tCar('changeLabel'),
                    hint: t('carHint'),
                    browse: t('carBrowse'),
                    dialog: carProps.strings.dialog,
                  }}
                />
              </div>
            </div>
          )}
          {figuresText === null ? null : (
            <p className={styles.figures} data-testid="home-figures">
              {figuresText}
            </p>
          )}
        </div>
      </section>
      <div className="page">
        {root === undefined ? (
          <CategoryEmpty heading={t('emptyHeading')} body={t('emptyBody')} />
        ) : (
          <>
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>{t('categoriesHeading')}</h2>
              <a
                href={withCar(categoryPath(root.slug), slug)}
                className={styles.allLink}
                data-testid="home-all-link"
              >
                <span>{t('allLink')}</span>
                <span className={styles.allCount} data-testid="home-all-count">
                  {t('productCount', { count: root.productCount })}
                </span>
              </a>
            </div>
            <CategoryTiles
              tiles={root.children.map((child) => ({
                key: child.slug,
                href: withCar(categoryPath(child.slug), slug),
                name: child.name,
                count: t('productCount', { count: child.productCount }),
                illustration: toIllustrationKey(child.slug),
              }))}
            />
            <HomeSteps
              heading={t('stepsHeading')}
              steps={[
                { title: t('step1Title'), body: t('step1Body') },
                { title: t('step2Title'), body: t('step2Body') },
                { title: t('step3Title'), body: t('step3Body') },
              ]}
              link={{ href: withCar('/como-nos-financiamos', slug), label: tFooter('funding') }}
            />
          </>
        )}
      </div>
    </main>
  );
}
