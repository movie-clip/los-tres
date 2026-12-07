import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { getCarControlProps } from '@/app/PublicChrome';
import { Breadcrumb } from '@/components/Breadcrumb';
import { CarNotice } from '@/components/CarNotice';
import { CategoryCarAction } from '@/components/CategoryCarAction';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { CategoryFitLine } from '@/components/CategoryFitLine';
import {
  FilterColumn,
  FilterNote,
  FilterSheet,
  FilterSheetButton,
  FilterStrip,
} from '@/components/CategoryFilters';
import { CategorySort } from '@/components/CategorySort';
import { CategorySortScroll } from '@/components/CategorySortScroll';
import { CATEGORY_TOOLBAR_ID, CategoryToolbar } from '@/components/CategoryToolbar';
import { toIllustrationKey } from '@/components/CategoryIllustration';
import { CountsLine } from '@/components/CountsLine';
import { DemoNotice } from '@/components/DemoNotice';
import { fitMarkKind } from '@/components/FitMark';
import { ListingGroup, groupRuns } from '@/components/ListingGroup';
import { filterLeftOutText, filtersView } from '@/components/category-filter-copy';
import { groupCopy } from '@/components/listing-group-copy';
import { oilRowTags, perLitreCopy, type OilRowFormat } from '@/components/oil-row-copy';
import { ListingNote } from '@/components/ListingNote';
import { Pagination, type PaginationLink } from '@/components/Pagination';
import { ProductGrid } from '@/components/ProductGrid';
import { SubcategoryLinks } from '@/components/SubcategoryLinks';
import { getPublicOrigin, getSiteName } from '@/config/site';
import { countArgs, formatCount } from '@/i18n/count';
import { getCarContext, openedWithCoche, selectedSlug } from '@/server/car/context';
import { carLinks } from '@/server/car/return-path';
import { selectedVehicleId } from '@/server/car/state';
import { getPublicSubcategories } from '@/server/catalogue/category-tree';
import {
  categoryPageArgs,
  NO_ATTRIBUTE_SELECTION,
  parseCategoryListingQuery,
  sortParamValue,
  type AttributeSelection,
  type CategorySearchParams,
  type CategorySort as CategorySortValue,
} from '@/server/catalogue/category-query';
import { categoryOwnPath } from '@/server/catalogue/own-path';
import { loadCategoryPage } from '@/server/catalogue/page-loads';
import {
  categoryListingPath,
  categoryPath,
  productPath,
  withCar,
} from '@/server/catalogue/paths';
import { pageSeo } from '@/server/catalogue/seo';
import { formatVolumeMl } from '@/server/category-attributes';
import { formatEuroCents } from '@/server/money';

import styles from './page.module.css';

export const dynamic = 'force-dynamic';

// The message key of each sort's label. The options and their order are categorySorts(slug);
// a sort added there without a label here fails tsc.
const SORT_LABEL_KEYS: Record<
  CategorySortValue,
  'sortPriceAsc' | 'sortPricePerLitre' | 'sortPriceDesc' | 'sortName'
> = {
  'price-asc': 'sortPriceAsc',
  'price-per-litre': 'sortPricePerLitre',
  'price-desc': 'sortPriceDesc',
  name: 'sortName',
};

// The one euro and volume writers, for the engine-oil row strings (S17.2).
const OIL_FORMAT: OilRowFormat = { euros: formatEuroCents, volume: formatVolumeMl };

type CategoryPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<CategorySearchParams>;
};

export async function generateMetadata({
  params,
  searchParams,
}: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const query = parseCategoryListingQuery(await searchParams);
  const car = await getCarContext();
  // The same eight arguments as the page, so cache() shares the one read.
  const category = await loadCategoryPage(...categoryPageArgs(slug, query, selectedVehicleId(car)));
  if (category === null) return {};
  const t = await getTranslations('Category');
  const values = { category: category.name, page: category.page, siteName: getSiteName() };
  return {
    title: category.page > 1 ? t('metaTitlePaged', values) : t('metaTitle', values),
    description: t('metaDescription', { category: category.name }),
    ...pageSeo(
      getPublicOrigin(),
      categoryPath(category.slug, category.page),
      category.indexable && !openedWithCoche(car),
    ),
  };
}

export default async function CategoryPage({ params, searchParams }: CategoryPageProps) {
  const { slug } = await params;
  const query = parseCategoryListingQuery(await searchParams);
  const car = await getCarContext();
  const category = await loadCategoryPage(...categoryPageArgs(slug, query, selectedVehicleId(car)));
  if (category === null) notFound();

  // The links to the children: only on a root that lists products; the read itself returns [] for any other slug.
  const showsSubcategories = category.ancestors.length === 0;
  // The fit line's car action reads the header's one build of the car props (the home's precedent):
  // none when the vehicle list is unavailable, since that state draws no line.
  const drawsFitLine = car.state !== 'unavailable';
  const [t, tFit, tProduct, tDemo, tCar, subcategories, carProps] = await Promise.all([
    getTranslations('Category'),
    getTranslations('Fit'),
    getTranslations('Product'),
    getTranslations('DemoNotice'),
    getTranslations('Car'),
    showsSubcategories ? getPublicSubcategories(category.slug) : Promise.resolve([]),
    drawsFitLine ? getCarControlProps() : Promise.resolve(null),
  ]);
  // First child of every `main` below, ahead of the demo notice.
  const carNotice = car.state === 'unrecognised' ? <CarNotice text={tCar('unknownNotice')} /> : null;
  // What every internal link carries: the selected car, else nothing (D11).
  const carSlug = selectedSlug(car);
  // The fit view: only with a selected car, whose listing the loader filtered. Without one the page is as it was.
  const carFit =
    car.state === 'selected' && category.fit !== null
      ? { name: car.vehicle.name, counts: category.fit }
      : null;

  // The product page's form (S19.5, row A-7): "Inicio", the ancestors root first, then the category itself
  // as the current page. Always drawn, a root included. Every link keeps the car.
  const breadcrumb = (
    <Breadcrumb
      label={tProduct('breadcrumbLabel')}
      items={[
        { name: tProduct('breadcrumbHome'), href: withCar('/', carSlug) },
        ...category.ancestors.map((crumb) => ({
          name: crumb.name,
          href: withCar(categoryPath(crumb.slug), carSlug),
        })),
      ]}
      current={category.name}
    />
  );

  // The h1 names the car's model and generation with a selected car (D-2 Q6); the document title never does.
  const title =
    car.state === 'selected'
      ? t('titleCar', {
          category: category.name,
          model: car.vehicle.model,
          generation: car.vehicle.generation,
        })
      : category.name;

  // The fit line (S19.5, 05-design C4): fits or none with a selected car, choose with no car or an
  // unrecognised one, nothing when the vehicle list is unavailable. Its action is the header picker's
  // own no-script link, returning to this listing (D4b).
  let fitLine = null;
  if (carProps !== null) {
    const links = carLinks(car, categoryOwnPath(category));
    const selected = car.state === 'selected';
    const action = (
      <CategoryCarAction
        car={carProps.car}
        options={carProps.options}
        href={selected ? (links.change ?? links.select) : links.select}
        label={selected ? tCar('change') : t('fitChoose')}
        ariaLabel={selected ? tCar('changeLabel') : t('fitChooseLabel')}
        dialog={carProps.strings.dialog}
      />
    );
    if (car.state === 'selected') {
      // The loader always gives a selected car's listing its counts; without them no line is drawn.
      if (category.fit !== null) {
        fitLine =
          category.fit.fitsCount > 0 ? (
            <CategoryFitLine
              state="fits"
              lead={t('fitLineFits', { car: car.vehicle.name, power: String(car.vehicle.powerCv) })}
              action={action}
            />
          ) : (
            <CategoryFitLine state="none" lead={t('fitLineNone', { car: car.vehicle.name })} action={action} />
          );
      }
    } else {
      fitLine = <CategoryFitLine state="choose" lead={t('fitLineNoCar')} action={action} />;
    }
  }

  const selectedBrandSlug = category.selectedBrand?.slug ?? null;
  const sort = category.sort;
  // The attribute selection the loader applied: only on a category with the engine-oil filter set, so no link elsewhere carries one.
  const filter = category.attributeFilter;
  const attributes = filter?.selection ?? NO_ATTRIBUTE_SELECTION;
  const attributesActive = (filter?.activeKeys.length ?? 0) > 0;
  // Every link keeps the sort, the brand and the attributes it does not change. A page below 2 is the clean path.
  const pageHref = (page: number) =>
    withCar(
      categoryListingPath(category.slug, { brand: selectedBrandSlug, sort, page, attributes }),
      carSlug,
    );
  const counts = {
    count: category.productCount,
    page: category.page,
    pages: category.pageCount,
  };

  const previous: PaginationLink | null =
    category.page > 1
      ? { href: pageHref(category.page - 1), label: t('previousPage') }
      : null;
  const next: PaginationLink | null =
    category.page < category.pageCount
      ? { href: pageHref(category.page + 1), label: t('nextPage') }
      : null;

  // The sort switch (S19.5, row A-4): one plain link per sort the category offers, in the loader's order, keeping
  // the brand, the attributes and the car and dropping the page; the default sort is the clean address. The loader
  // already fell back for a sort the category does not offer. Nothing to sort with no results.
  const hasResults = category.state === 'results';
  const sortControl = hasResults ? (
    <CategorySort
      label={t('sortLabel')}
      options={category.sorts.map((option) => ({
        key: sortParamValue(option),
        href: withCar(
          categoryListingPath(category.slug, { brand: selectedBrandSlug, sort: option, attributes }),
          carSlug,
        ),
        label: t(SORT_LABEL_KEYS[option]),
        current: option === sort,
      }))}
    />
  ) : null;
  // The per-litre sort lists the products with no volume last, and says so when there is one (S17.2).
  const sortNote =
    hasResults && sort === 'price-per-litre' && (category.withoutVolumeCount ?? 0) > 0 ? (
      <p className={styles.line} data-testid="category-sort-note">
        {t('sortNoVolumeNote')}
      </p>
    ) : null;

  // The count slot (D8b): without a car the toolbar's plain count, with one the counts line under the toolbar
  // (fits, no data, hidden). Neither carries the page: "Página n de m" is the pagination's (AC 33).
  const toolbarCount =
    hasResults && carFit === null ? t('toolbarCount', countArgs(category.productCount)) : null;
  const carCountsLine =
    hasResults && carFit !== null ? (
      <p className={styles.line} data-testid="category-summary">
        <CountsLine
          parts={[
            tFit('countFits', countArgs(carFit.counts.fitsCount)),
            tFit('countUnknown', { count: formatCount(carFit.counts.unknownCount) }),
            tFit('countLeftOut', countArgs(carFit.counts.leftOutCount)),
          ]}
        />
      </p>
    ) : null;

  // Listing with no brand and no attribute, keeping the sort and the car: the empty states' way out
  // and every "Borrar filtros" (AC 24, 27; S19.5 AC 20 to 22).
  const clearedHref = withCar(categoryListingPath(category.slug, { sort }), carSlug);
  const removeFilter = {
    href: clearedHref,
    label: attributesActive ? t('filterNoMatchAction') : t('noMatchAction'),
  };

  // The panel: one view, brand first, drawn as the popover sheet below 64rem and the column from 64rem,
  // and its strip above the toolbar. Null when no group draws: no panel, no strip, no button (AC 3).
  // Every link keeps the selections it does not change, the sort and the car, and drops the page.
  const brandHref = (brandSlug: string | null) =>
    withCar(categoryListingPath(category.slug, { brand: brandSlug, sort, attributes }), carSlug);
  const attributeHref = (selection: AttributeSelection) =>
    withCar(
      categoryListingPath(category.slug, { brand: selectedBrandSlug, sort, attributes: selection }),
      carSlug,
    );
  const panel = filtersView(
    t,
    { brands: category.brands, selectedBrand: category.selectedBrand, attributes: filter },
    {
      brandHref,
      attributeHref,
      removeAllHref: clearedHref,
    },
  );
  // The left-out note: with a selection and a product it left out, on every page and when empty.
  const note =
    filter !== null && filter.activeKeys.length > 0 && filter.leftOutCount > 0 ? (
      <FilterNote text={filterLeftOutText(t, filter.activeKeys, filter.leftOutCount)} />
    ) : null;

  // The card of one product. A card with a fit group sits in a listing group: h3 title, and the mark its group gives.
  const toCard = (product: (typeof category.products)[number]) => {
    const kind = fitMarkKind(product.fitGroup);
    return {
      key: product.slug,
      href: withCar(productPath(product.slug), carSlug),
      title: product.title,
      brand: product.brand,
      spec:
        product.partNumber === null ? null : t('specRef', { partNumber: product.partNumber }),
      // "Desde" only when the price is the lowest of several offers.
      priceFrom: product.offerCount >= 2 ? t('priceFrom') : null,
      price: formatEuroCents(product.lowestPriceCents),
      shopCount: tProduct('shopCount', { count: product.shopCount }),
      illustration: toIllustrationKey(product.categorySlug),
      fit:
        kind === null
          ? null
          : { kind, label: kind === 'fits' ? tFit('markFits') : tFit('markNoFit') },
      headingLevel: product.fitGroup === null ? (2 as const) : (3 as const),
      // Engine oil only: the tags and the per-litre the loader gave (null unless the row's category has the engine-oil filter set).
      tags: oilRowTags(t, product.oil, OIL_FORMAT),
      perLitre: perLitreCopy(t, product.oil?.pricePerLitreCents ?? null, OIL_FORMAT),
    };
  };

  let listing;
  if (category.state === 'no-match') {
    // No-match is reached only with an attribute selection (S17.5, #518).
    listing = (
      <CategoryEmpty
        heading={t('filterNoMatchHeading')}
        body={t('filterNoMatchBody')}
        action={removeFilter}
      />
    );
  } else if (category.state === 'all-left-out' && carFit !== null) {
    // Every product of the category or brand was hidden: the way out is another car (or no brand).
    const links = carLinks(car, categoryOwnPath(category));
    const changeCar = {
      href: links.change ?? links.select,
      label: tFit('changeCar'),
      testId: 'fit-change-car',
    };
    // With a brand or an attribute selection the first way out removes them (D-11 of the design).
    const narrowed = selectedBrandSlug !== null || attributesActive;
    listing = (
      <CategoryEmpty
        heading={t('allOutHeading', { car: carFit.name })}
        body={tFit('allOutBody', countArgs(carFit.counts.leftOutCount))}
        action={narrowed ? removeFilter : changeCar}
        secondAction={narrowed ? changeCar : undefined}
      />
    );
  } else if (carFit !== null) {
    const runs = groupRuns(category.products, (product) => {
      // The loader gives every card of a car listing a group; a card without one is a fault, never shown as a group.
      if (product.fitGroup === null) throw new Error('category: card without a fit group');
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
            {...groupCopy(tFit, run.group, carFit.name, null)}
          >
            <ProductGrid cards={run.items.map(toCard)} />
          </ListingGroup>
        ))}
      </>
    );
  } else {
    listing = <ProductGrid cards={category.products.map(toCard)} />;
  }

  // Strip, toolbar, the sheet (the toolbar's next sibling, D7b), the car counts line, the sort note, the left-out
  // note, the listing and the pagination (D8a): beside the panel's column when one is drawn, else full width.
  const results = (
    <>
      {panel === null ? null : <FilterStrip view={panel} />}
      <CategoryToolbar
        filters={panel === null ? null : <FilterSheetButton view={panel} />}
        sort={sortControl}
        count={toolbarCount}
      />
      {panel === null ? null : <FilterSheet view={panel} />}
      {sortControl === null ? null : <CategorySortScroll toolbarId={CATEGORY_TOOLBAR_ID} />}
      {carCountsLine}
      {sortNote}
      {note}
      {listing}
      {category.state === 'results' && category.pageCount > 1 ? (
        <Pagination
          navLabel={t('paginationLabel')}
          indicator={t('pageIndicator', counts)}
          previous={previous}
          next={next}
        />
      ) : null}
    </>
  );

  return (
    <main className="page">
      {carNotice}
      {category.demoOnly && <DemoNotice text={tDemo('body')} />}
      {breadcrumb}
      <div className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.note}>{tProduct('vatIncluded')}</p>
        {fitLine}
      </div>
      {/* Navigation to a child at page 1: only the car, never the brand, sort or page (D-4). */}
      <SubcategoryLinks
        label={t('subcategoriesLabel')}
        links={subcategories.map((child) => ({
          key: child.slug,
          href: withCar(categoryPath(child.slug), carSlug),
          name: child.name,
        }))}
      />
      {panel === null ? (
        results
      ) : (
        <div className={styles.withFilters}>
          <FilterColumn view={panel} />
          <div className={styles.results}>{results}</div>
        </div>
      )}
    </main>
  );
}
