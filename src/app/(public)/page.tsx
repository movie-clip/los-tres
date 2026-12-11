import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { CarNotice } from '@/components/CarNotice';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { HomeCarAction } from '@/components/HomeCarAction';
import { HomeDepartments } from '@/components/HomeDepartments';
import { HomeSteps } from '@/components/HomeSteps';
import { SearchForm } from '@/components/SearchForm';
import { getCarControlProps } from '@/app/PublicChrome';
import { getPublicOrigin } from '@/config/site';
import { countArgs, formatCount } from '@/i18n/count';
import { getCarContext, openedWithCoche, selectedSlug } from '@/server/car/context';
import { selectedModelLabel } from '@/server/car/picker';
import { getHomeCatalogue } from '@/server/catalogue/home-catalogue';
import { categoryPath, SEARCH_PANEL_PATH, SEARCH_PATH, withCar } from '@/server/catalogue/paths';
import { pageSeo } from '@/server/catalogue/seo';

import styles from './page.module.css';

export const dynamic = 'force-dynamic';

// The id of the catalogue heading, which names the card list. The page has one catalogue.
const EXPLORE_HEADING_ID = 'home-explore-heading';

// The home page is indexable unless it was opened with `coche` (S5.7); the title and
// description come from the root layout.
export async function generateMetadata(): Promise<Metadata> {
  const car = await getCarContext();
  return pageSeo(getPublicOrigin(), '/', !openedWithCoche(car));
}

export default async function HomePage() {
  // The car line reads the header's own props: one React-cached build per request (S17.4).
  const [t, tSearch, tCar, tFooter, { tree, figures }, car, carProps] = await Promise.all([
    getTranslations('Home'),
    getTranslations('Search'),
    getTranslations('Car'),
    getTranslations('Footer'),
    getHomeCatalogue(),
    getCarContext(),
    getCarControlProps(),
  ]);

  // The first group in the admin's order: "Ver todo" opens it when it is the only one (S19.3 D10).
  const root = tree[0];
  // What every internal link carries: the selected car, else nothing (D11).
  const slug = selectedSlug(car);
  // The raw count picks the plural; the grouped text is what prints. One writer (src/i18n/count.ts) for the subline,
  // the cards and "Ver todo", so they cannot disagree (S19.3 C4).
  const productCount = (count: number) => t('productCount', countArgs(count));
  // The headline names the selected car's model and generation, only with a catalogue (S19.3 C3).
  const modelLabel = root === undefined ? null : selectedModelLabel(carProps.options, carProps.car);

  let subline = t('tagline');
  if (figures !== null && figures.groups === 1) {
    subline = t('sublineOne', { products: figures.products, productsText: formatCount(figures.products) });
  } else if (figures !== null) {
    subline = t('subline', {
      products: figures.products,
      productsText: formatCount(figures.products),
      groups: figures.groups,
      groupsText: formatCount(figures.groups),
    });
  }

  return (
    <main>
      <section className={styles.hero} data-testid="home-panel">
        <div className={styles.heroInner}>
          {car.state === 'unrecognised' && (
            <div className={styles.notice}>
              <CarNotice text={tCar('unknownNotice')} />
            </div>
          )}
          <h1 className={styles.title}>
            {modelLabel === null ? t('heading') : t('headingCar', { car: modelLabel })}
          </h1>
          <p className={styles.subline} data-testid="home-subline">
            {subline}
          </p>
          {root === undefined ? null : (
            <SearchForm
              variant="hero"
              action={SEARCH_PATH}
              formLabel={tSearch('formLabel')}
              fieldLabel={t('searchLabel')}
              button={t('searchButton')}
              hint={t('searchHint')}
              value={null}
              car={slug}
              placeholder={t('searchPlaceholder')}
              live={{
                endpoint: SEARCH_PANEL_PATH,
                car: slug,
                strings: {
                  listLabel: t('liveResultsLabel'),
                  categories: t('liveGroupCategories'),
                  products: t('liveGroupProducts'),
                  from: t('liveFrom'),
                  failed: t('liveFailed'),
                  shortcut: t('liveShortcut'),
                },
              }}
            />
          )}
          {root === undefined ? null : (
            <HomeCarAction
              car={carProps.car}
              options={carProps.options}
              links={{ select: carProps.links.select, change: carProps.links.change, remove: carProps.links.remove }}
              strings={{
                select: tCar('select'),
                change: tCar('change'),
                changeLabel: tCar('changeLabel'),
                hint: t('carHint'),
                dialog: carProps.strings.dialog,
                // S19.9: the per-car strings are templates, filled on the client (the placeholder passed as its own value).
                recent: {
                  label: tCar('recentLabel'),
                  title: tCar('recentTitle', { make: '{make}', model: '{model}' }),
                  name: tCar('recentName', { make: '{make}', model: '{model}', engine: '{engine}' }),
                  forget: tCar('forgetLabel', { car: '{car}' }),
                  forgotten: tCar('recentForgotten', { car: '{car}' }),
                  add: tCar('addVisible'),
                  addLabel: tCar('addLabel'),
                },
              }}
            />
          )}
        </div>
      </section>
      <div className={`page ${styles.below}`}>
        {root === undefined ? <CategoryEmpty heading={t('emptyHeading')} body={t('emptyBody')} /> : null}
        {root === undefined ? null : (
          <section className={styles.catalogue} aria-labelledby={EXPLORE_HEADING_ID}>
            <div className={styles.catalogueHead}>
              <h2 id={EXPLORE_HEADING_ID} className={styles.sectionTitle}>
                {t('exploreHeading')}
              </h2>
              {/* With exactly one group "Ver todo" opens it; with more the home has no page for the
                  whole catalogue, so nothing is drawn (S19.3 Q-2). */}
              {tree.length === 1 ? (
                <a
                  href={withCar(categoryPath(root.slug), slug)}
                  className={styles.allLink}
                  data-testid="home-all-link"
                >
                  <span>{t('allLink')}</span>
                  <span className={styles.allCount}>{productCount(root.productCount)}</span>
                </a>
              ) : null}
            </div>
            <HomeDepartments
              labelledBy={EXPLORE_HEADING_ID}
              departments={tree.map((group) => ({
                key: group.slug,
                href: withCar(categoryPath(group.slug), slug),
                name: group.name,
                count: productCount(group.productCount),
                chipsLabel: t('departmentCategories', { name: group.name }),
                chips: group.children.map((child) => ({
                  key: child.slug,
                  href: withCar(categoryPath(child.slug), slug),
                  name: child.name,
                })),
              }))}
            />
          </section>
        )}
        {root === undefined ? null : (
          <HomeSteps
            heading={t('stepsHeading')}
            steps={[
              { title: t('step1Title'), body: t('step1Body') },
              { title: t('step2Title'), body: t('step2Body') },
              { title: t('step3Title'), body: t('step3Body') },
            ]}
            link={{ href: withCar('/como-nos-financiamos', slug), label: tFooter('funding') }}
          />
        )}
      </div>
    </main>
  );
}
