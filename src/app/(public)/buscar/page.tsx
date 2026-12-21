import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { BrowseCategories } from '@/components/BrowseCategories';
import { browseCategoriesView } from '@/components/browse-categories-copy';
import { CarNotice } from '@/components/CarNotice';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { FilterNoMatchList } from '@/components/FilterNoMatchList';
import { filterEmptyCard } from '@/components/filter-empty-copy';
import {
  FilterColumn,
  FilterSheet,
  FilterSheetButton,
  FilterStrip,
} from '@/components/CategoryFilters';
import { CategorySort } from '@/components/CategorySort';
import { CategorySortScroll } from '@/components/CategorySortScroll';
import { CATEGORY_TOOLBAR_ID, CategoryToolbar } from '@/components/CategoryToolbar';
import { CountsLine } from '@/components/CountsLine';
import { DemoNotice } from '@/components/DemoNotice';
import { ListingCards } from '@/components/ListingCards';
import { ListingGroup, groupRuns } from '@/components/ListingGroup';
import { filtersView } from '@/components/category-filter-copy';
import { listingCardProps, type ListingCardCopy } from '@/components/listing-card-copy';
import { groupCopy } from '@/components/listing-group-copy';
import type { OilRowFormat } from '@/components/oil-row-copy';
import { ListingNote } from '@/components/ListingNote';
import { Pagination, type PaginationLink } from '@/components/Pagination';
import { SearchForm } from '@/components/SearchForm';
import { withShopRemoveChips } from '@/components/search-filter-copy';
import { chosenShops } from '@/components/shop-strip-copy';
import { getPublicOrigin, getSiteName } from '@/config/site';
import { countArgs, formatCount } from '@/i18n/count';
import { getCarContext, selectedSlug } from '@/server/car/context';
import { carLinks } from '@/server/car/return-path';
import { selectedVehicleId } from '@/server/car/state';
import { getBrowsePanel } from '@/server/catalogue/browse-tree';
import { sortParamValue } from '@/server/catalogue/category-query';
import { searchOwnPath } from '@/server/catalogue/own-path';
import { loadSearchPage } from '@/server/catalogue/page-loads';
import {
  productPath,
  SEARCH_PATH,
  searchPath,
  withCar,
  type SearchLinkState,
} from '@/server/catalogue/paths';
import {
  parseSearchListingQuery,
  SEARCH_SORTS,
  searchPageArgs,
  type SearchParams,
  type SearchSort,
} from '@/server/catalogue/search-listing-query';
import { pageSeo } from '@/server/catalogue/seo';
import { buildCardShopsView } from '@/server/catalogue/shop-lines';
import { formatVolumeMl } from '@/server/category-attributes';
import { goPath } from '@/server/clicks/go-path';
import { formatEuroCents } from '@/server/money';

import styles from './page.module.css';

export const dynamic = 'force-dynamic';

// The message key of each sort's label; a sort added to SEARCH_SORTS without one here fails tsc.
const SORT_LABEL_KEYS: Record<SearchSort, 'sortPriceAsc' | 'sortPriceDesc' | 'sortName'> = {
  'price-asc': 'sortPriceAsc',
  'price-desc': 'sortPriceDesc',
  name: 'sortName',
};

// The one euro and volume writers, for the engine-oil row strings (S17.2).
const OIL_FORMAT: OilRowFormat = { euros: formatEuroCents, volume: formatVolumeMl };

type SearchPageProps = {
  searchParams: Promise<SearchParams>;
};

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const query = parseSearchListingQuery(await searchParams);
  const car = await getCarContext();
  // The page's own cached read (page-loads.ts), shared with the metadata and the chrome.
  const result = await loadSearchPage(...searchPageArgs(query, selectedVehicleId(car)));
  if (result === null) return {};
  const t = await getTranslations('Search');
  const siteName = getSiteName();
  const title =
    result.state === 'empty-query'
      ? t('metaTitle', { siteName })
      : result.state === 'results' && result.page > 1
        ? t('metaTitleTermPaged', { term: result.term, page: result.page, siteName })
        : t('metaTitleTerm', { term: result.term, siteName });
  // Every state is noindex with no canonical, whatever the query (D-1).
  return { title, ...pageSeo(getPublicOrigin(), SEARCH_PATH, false) };
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const query = parseSearchListingQuery(await searchParams);
  const car = await getCarContext();
  // The page's own cached read (page-loads.ts), shared with the metadata and the chrome.
  const result = await loadSearchPage(...searchPageArgs(query, selectedVehicleId(car)));
  if (result === null) notFound();

  const [t, tFit, tProduct, tCategory, tDemo, tCar] = await Promise.all([
    getTranslations('Search'),
    getTranslations('Fit'),
    getTranslations('Product'),
    getTranslations('Category'),
    getTranslations('DemoNotice'),
    getTranslations('Car'),
  ]);
  // First child of every `main` below, ahead of the demo notice.
  const carNotice = car.state === 'unrecognised' ? <CarNotice text={tCar('unknownNotice')} /> : null;
  // What every internal link carries: the selected car, else nothing (D11).
  const slug = selectedSlug(car);

  const form = (
    <SearchForm
      variant="page"
      action={SEARCH_PATH}
      formLabel={t('formLabel')}
      fieldLabel={t('fieldLabel')}
      button={t('button')}
      hint={t('hint')}
      value={result.term}
      car={slug}
    />
  );

  // The counts line with a car: the term, then fits, no data and hidden (and, when there are
  // any, the exact matches) joined by a middle dot, then the page indicator when there are several pages.
  const carCountsLine = (
    term: string,
    parts: { fits: number; unknown: number; leftOut: number; exact: number },
    pageIndicator: string | null,
  ) => (
    <CountsLine
      prefix={t('summaryCarPrefix', { term })}
      parts={[
        tFit('countFits', countArgs(parts.fits)),
        tFit('countUnknown', { count: formatCount(parts.unknown) }),
        tFit('countLeftOut', countArgs(parts.leftOut)),
        ...(parts.exact > 0 ? [tFit('countExact', countArgs(parts.exact))] : []),
        ...(pageIndicator === null ? [] : [pageIndicator]),
      ]}
    />
  );

  if (result.state === 'all-left-out') {
    // The loader returns this state only with a car (page 1 only); anything else is a fault, never a mislabelled card.
    if (car.state !== 'selected') throw new Error('search: all-left-out without a selected car');
    // Nothing is listed, so every other part of the line is zero by the contract.
    const line = carCountsLine(
      result.term,
      { fits: 0, unknown: 0, leftOut: result.leftOutCount, exact: 0 },
      null,
    );
    const links = carLinks(car, searchOwnPath(result));
    return (
      <main className="page">
        {carNotice}
        <div className={styles.header}>
          <h1 className={styles.title}>{t('heading')}</h1>
          <p className={styles.note}>{tProduct('vatIncluded')}</p>
        </div>
        <section className={styles.panel} data-testid="search-panel">
          {form}
          <p className={styles.count} data-testid="search-summary">
            {line}
          </p>
        </section>
        <CategoryEmpty
          heading={t('allOutHeading', { car: car.vehicle.name })}
          body={t('allOutBody', { ...countArgs(result.leftOutCount), term: result.term })}
          action={{
            href: links.change ?? links.select,
            label: tFit('changeCar'),
            testId: 'fit-change-car',
          }}
        />
      </main>
    );
  }

  if (result.state !== 'results' && result.state !== 'filter-empty') {
    // No result and no query: the public categories follow the card (S20.8); null draws none.
    const [tHome, tEmpty, browsePanel] = await Promise.all([
      getTranslations('Home'),
      getTranslations('Empty'),
      getBrowsePanel(),
    ]);
    return (
      <main className="page">
        {carNotice}
        <div className={styles.header}>
          <h1 className={styles.title}>{t('heading')}</h1>
        </div>
        <section className={styles.panel} data-testid="search-panel">
          {form}
        </section>
        {result.state === 'empty-query' ? (
          <CategoryEmpty heading={t('promptHeading')} body={t('promptBody')} />
        ) : (
          <CategoryEmpty
            heading={t('noResultsHeading')}
            body={t('noResultsBody', { term: result.term })}
            drawing="no-result"
          />
        )}
        {browsePanel === null ? null : (
          <BrowseCategories
            {...browseCategoriesView({ home: tHome, empty: tEmpty }, browsePanel, slug)}
          />
        )}
      </main>
    );
  }

  // The choices, the links and the panel, all from the loader's result and never from the request, so a value that
  // is no choice leaves no trace (S17.8 AC 22). Each link keeps the term, the brand, the shops, the sort and the car
  // it does not change, and drops the page unless it gives one.
  const { term, sort } = result;
  const shops = chosenShops(result.shops);
  const brand = result.selectedBrand?.slug ?? null;
  const linkTo = (change: Omit<SearchLinkState, 'term'>) =>
    withCar(searchPath({ term, brand, shops, sort, ...change }), slug);
  const shopsHref = (slugs: readonly string[]) => linkTo({ shops: slugs });
  // "Borrar filtros" wherever it is drawn: no brand and no shop (D-33).
  const clearedHref = linkTo({ brand: null, shops: [] });

  // One product and nothing chosen: nothing to narrow, whatever its shops (D-28).
  const hasChoice = brand !== null || shops.length > 0;
  const view =
    result.termProductCount === 1 && !hasChoice
      ? null
      : filtersView(
          tCategory,
          {
            brands: result.brands,
            selectedBrand: result.selectedBrand,
            attributes: null,
            shops: { list: result.shops, href: shopsHref },
          },
          {
            brandHref: (brandSlug) => linkTo({ brand: brandSlug }),
            // Never called: search has no attribute group (D-2).
            attributeHref: () => linkTo({}),
            removeAllHref: clearedHref,
          },
        );
  const panel =
    view === null
      ? null
      : withShopRemoveChips(view, result.shops, {
          href: shopsHref,
          activeLabel: tCategory('filterActiveLabel'),
          removeLabel: (shop) => t('shopRemoveLabel', { shop }),
        });

  // Nothing to sort with one product or none (AC 32).
  const sortControl =
    result.state === 'results' && result.productCount >= 2 ? (
      <CategorySort
        label={tCategory('sortLabel')}
        options={SEARCH_SORTS.map((option) => ({
          key: sortParamValue(option),
          href: linkTo({ sort: option }),
          label: tCategory(SORT_LABEL_KEYS[option]),
          current: option === sort,
        }))}
      />
    ) : null;

  // The strip, the toolbar (its count slot unused: the count is in the card above), the sheet and the body,
  // beside the column when a group draws, else full width with no wrapper.
  const withPanel = (body: ReactNode) => {
    const results = (
      <>
        {panel === null ? null : <FilterStrip view={panel} />}
        <CategoryToolbar
          filters={panel === null ? null : <FilterSheetButton view={panel} />}
          sort={sortControl}
          count={null}
        />
        {panel === null ? null : <FilterSheet view={panel} />}
        {sortControl === null ? null : <CategorySortScroll toolbarId={CATEGORY_TOOLBAR_ID} />}
        {body}
      </>
    );
    return panel === null ? (
      results
    ) : (
      <div className={styles.withFilters}>
        <FilterColumn view={panel} />
        <div className={styles.results}>{results}</div>
      </div>
    );
  };

  if (result.state === 'filter-empty') {
    // The term has products and the choices together leave none (AC 44): the panel stays so each can be undone,
    // and the card holds the form alone, with no count. S20.8 (AC 25, 26): the plural counts the strip's chips (brand,
    // then each chosen shop), and from two the card lists them as removal links.
    const emptyCard = filterEmptyCard(panel?.active?.chips ?? []);
    return (
      <main className="page">
        {carNotice}
        <div className={styles.header}>
          <h1 className={styles.title}>{t('heading')}</h1>
          <p className={styles.note}>{tProduct('vatIncluded')}</p>
        </div>
        <section className={styles.panel} data-testid="search-panel">
          {form}
        </section>
        {withPanel(
          <CategoryEmpty
            heading={t('filterEmptyHeading')}
            body={t('filterEmptyBody', { term, count: emptyCard.count })}
            action={{ href: clearedHref, label: tCategory('filterNoMatchAction') }}
          >
            <FilterNoMatchList links={emptyCard.links} />
          </CategoryEmpty>,
        )}
      </main>
    );
  }

  const counts = {
    ...countArgs(result.productCount),
    term: result.term,
    page: result.page,
    pages: result.pageCount,
  };
  const previous: PaginationLink | null =
    result.page > 1
      ? { href: linkTo({ page: result.page - 1 }), label: tCategory('previousPage') }
      : null;
  const next: PaginationLink | null =
    result.page < result.pageCount
      ? { href: linkTo({ page: result.page + 1 }), label: tCategory('nextPage') }
      : null;

  // The fit view: only with a selected car, whose listing the loader filtered. Without one the page is as it was.
  const carFit =
    car.state === 'selected' && result.fit !== null
      ? { name: car.vehicle.name, counts: result.fit }
      : null;

  const countsLine =
    carFit === null
      ? result.pageCount > 1
        ? t('summaryPaged', counts)
        : t('summary', counts)
      : carCountsLine(
          result.term,
          {
            fits: carFit.counts.fitsCount,
            unknown: carFit.counts.unknownCount,
            leftOut: carFit.counts.leftOutCount,
            exact: carFit.counts.exactNoFitCount,
          },
          result.pageCount > 1 ? tCategory('pageIndicator', counts) : null,
        );

  // The card of one product (S19.6): the one mapping both listing pages share, over the shops view of its lines.
  // A card with a fit group sits in a listing group: h3 title, and the mark its group gives.
  const cardCopy: ListingCardCopy = {
    t: tCategory,
    tProduct,
    tFit,
    format: OIL_FORMAT,
    goHref: goPath,
    productHref: (productSlug) => withCar(productPath(productSlug), slug),
  };
  const toCard = (product: (typeof result.products)[number]) => ({
    key: product.slug,
    headingLevel: product.fitGroup === null ? (2 as const) : (3 as const),
    ...listingCardProps(product, buildCardShopsView(product), cardCopy),
  });

  let listing;
  if (carFit !== null) {
    const runs = groupRuns(result.products, (product) => {
      // The loader gives every card of a car listing a group; a card without one is a fault, never shown as a group.
      if (product.fitGroup === null) throw new Error('search: card without a fit group');
      return product.fitGroup;
    });
    listing = (
      <>
        {carFit.counts.fitsCount === 0 ? (
          <ListingNote text={tFit('noFitsNote', { car: carFit.name })} />
        ) : null}
        {runs.map((run) => (
          <ListingGroup
            key={run.group}
            group={run.group}
            {...groupCopy(tFit, run.group, carFit.name, carFit.counts.exactNoFitCount)}
          >
            <ListingCards cards={run.items.map(toCard)} />
          </ListingGroup>
        ))}
      </>
    );
  } else {
    listing = <ListingCards cards={result.products.map(toCard)} />;
  }

  return (
    <main className="page">
      {carNotice}
      {result.demoOnly && <DemoNotice text={tDemo('body')} short={tDemo('short')} />}
      <div className={styles.header}>
        <h1 className={styles.title}>{t('heading')}</h1>
        <p className={styles.note}>{tProduct('vatIncluded')}</p>
      </div>
      <section className={styles.panel} data-testid="search-panel">
        {form}
        <p className={styles.count} data-testid="search-summary">
          {countsLine}
        </p>
      </section>
      {withPanel(
        <>
          {listing}
          {result.pageCount > 1 ? (
            <Pagination
              navLabel={tCategory('paginationLabel')}
              indicator={tCategory('pageIndicator', counts)}
              previous={previous}
              next={next}
            />
          ) : null}
        </>,
      )}
    </main>
  );
}
