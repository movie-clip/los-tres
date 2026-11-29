import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import {
  BrandChips,
  NARROW_BRAND_CHIPS,
  VISIBLE_BRAND_CHIPS,
  splitOverflow,
  type BrandChip,
} from '@/components/BrandChips';
import { Breadcrumb } from '@/components/Breadcrumb';
import { CarNotice } from '@/components/CarNotice';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { FilterBar, FilterColumn, FilterNote } from '@/components/CategoryFilters';
import { CategoryResultsPanel } from '@/components/CategoryResultsPanel';
import { CategorySort } from '@/components/CategorySort';
import { toIllustrationKey } from '@/components/CategoryIllustration';
import { CountsLine } from '@/components/CountsLine';
import { DemoNotice } from '@/components/DemoNotice';
import { fitMarkKind } from '@/components/FitMark';
import { ListingGroup, groupRuns } from '@/components/ListingGroup';
import { filterLeftOutText, filtersView } from '@/components/category-filter-copy';
import { groupCopy } from '@/components/listing-group-copy';
import { ListingNote } from '@/components/ListingNote';
import { Pagination, type PaginationLink } from '@/components/Pagination';
import { ProductGrid } from '@/components/ProductGrid';
import { SubcategoryLinks } from '@/components/SubcategoryLinks';
import { getPublicOrigin, getSiteName } from '@/config/site';
import { LOCALE } from '@/i18n/locale';
import { getCarContext, openedWithCoche, selectedSlug } from '@/server/car/context';
import { carLinks } from '@/server/car/return-path';
import { selectedVehicleId } from '@/server/car/state';
import { getPublicCategoryPage } from '@/server/catalogue/category-page';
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
import {
  categoryListingParams,
  categoryListingPath,
  categoryPath,
  productPath,
  withCar,
} from '@/server/catalogue/paths';
import { pageSeo } from '@/server/catalogue/seo';
import { formatEuroCents } from '@/server/money';

import styles from './page.module.css';

export const dynamic = 'force-dynamic';

// The order of the sort options, and the message key of each label.
const SORT_OPTIONS: { sort: CategorySortValue; labelKey: 'sortPriceAsc' | 'sortPriceDesc' | 'sortName' }[] = [
  { sort: 'price-asc', labelKey: 'sortPriceAsc' },
  { sort: 'price-desc', labelKey: 'sortPriceDesc' },
  { sort: 'name', labelKey: 'sortName' },
];

// Counts can reach four digits; es-ES drops the separator there unless asked.
const countFormat = new Intl.NumberFormat(LOCALE, { useGrouping: 'always' });

// One database read per request, shared by generateMetadata and the page.
const load = cache(getPublicCategoryPage);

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
  const category = await load(...categoryPageArgs(slug, query, selectedVehicleId(car)));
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
  const category = await load(...categoryPageArgs(slug, query, selectedVehicleId(car)));
  if (category === null) notFound();

  // The links to the children: only on a root that lists products; the read itself returns [] for any other slug.
  const showsSubcategories = category.ancestors.length === 0 && category.state !== 'empty-category';
  const [t, tFit, tProduct, tNotFound, tDemo, tCar, subcategories] = await Promise.all([
    getTranslations('Category'),
    getTranslations('Fit'),
    getTranslations('Product'),
    getTranslations('NotFound'),
    getTranslations('DemoNotice'),
    getTranslations('Car'),
    showsSubcategories ? getPublicSubcategories(category.slug) : Promise.resolve([]),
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

  // The ancestors, root first, the category itself not listed: empty for a root, so no nav renders.
  const breadcrumb = (
    <Breadcrumb
      label={tProduct('breadcrumbLabel')}
      items={category.ancestors.map((crumb) => ({
        name: crumb.name,
        href: withCar(categoryPath(crumb.slug), carSlug),
      }))}
    />
  );

  if (category.state === 'empty-category') {
    return (
      <main className="page">
        {carNotice}
        {breadcrumb}
        <div className={styles.header}>
          <h1 className={styles.title}>{category.name}</h1>
        </div>
        <CategoryEmpty
          heading={t('emptyHeading')}
          body={t('emptyBody')}
          homeLabel={tNotFound('backHome')}
          homeHref={withCar('/', carSlug)}
        />
      </main>
    );
  }

  const selectedBrandSlug = category.selectedBrand?.slug ?? null;
  const sort = category.sort;
  // The attribute selection the loader applied: on aceite-de-motor only, so no link elsewhere carries one.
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

  // With a car or an attribute selection a chip counts what the page lists under them, so a brand
  // with nothing listed has no chip; under an attribute selection the selected brand keeps its chip (A-3).
  const listedBrands =
    carFit === null && !attributesActive
      ? category.brands
      : category.brands.filter(
          (brand) =>
            brand.productCount > 0 || (attributesActive && brand.slug === selectedBrandSlug),
        );
  const toChip = (brand: (typeof category.brands)[number]): BrandChip => {
    const selected = brand.slug === selectedBrandSlug;
    const values = { brand: brand.label, count: brand.productCount };
    return {
      key: brand.slug,
      // The selected chip toggles the filter off; the others select their brand. Both start at page 1.
      href: withCar(
        categoryListingPath(category.slug, {
          brand: selected ? null : brand.slug,
          sort,
          attributes,
        }),
        carSlug,
      ),
      label: brand.label,
      count: countFormat.format(brand.productCount),
      ariaLabel: selected ? t('brandChipSelectedLabel', values) : t('brandChipLabel', values),
      selected,
    };
  };
  const brandChips = listedBrands.map(toChip);
  // Two lists: a short one below 40rem and the long one from 40rem (BrandChips renders both).
  // One hidden brand is drawn in the row instead of behind "Más marcas (1)" (splitOverflow).
  const toList = (visible: number) => {
    const { shown, more: moreChips } = splitOverflow(brandChips, visible);
    return {
      chips: shown,
      moreChips,
      moreLabel: t('brandMore', { count: moreChips.length }),
    };
  };
  // The brand group is for a choice: two brands or more. Under an attribute selection it also
  // stays while a brand is selected, so that brand can always be removed (A-4, 04-ux § Components 7).
  const brands =
    listedBrands.length >= 2 || (attributesActive && selectedBrandSlug !== null) ? (
      <BrandChips
        groupLabel={t('brandGroupLabel')}
        // No chip is selected when the filter matched nothing: the way out is the action button.
        all={{
          href: withCar(categoryListingPath(category.slug, { sort, attributes }), carSlug),
          label: t('brandAll'),
          selected:
            (category.state === 'results' || category.state === 'all-left-out') &&
            selectedBrandSlug === null,
        }}
        narrow={toList(NARROW_BRAND_CHIPS)}
        wide={toList(VISIBLE_BRAND_CHIPS)}
      />
    ) : null;

  // Nothing to sort with no results.
  const sortControl =
    category.state === 'results' ? (
      <CategorySort
        action={categoryPath(category.slug)}
        label={t('sortLabel')}
        submitLabel={t('sortSubmit')}
        name="orden"
        options={SORT_OPTIONS.map((option) => ({
          value: sortParamValue(option.sort),
          label: t(option.labelKey),
        }))}
        selected={sortParamValue(sort)}
        // The listing parameters the sort keeps, by the links' own builder, then the car.
        hidden={[
          ...categoryListingParams({ brand: selectedBrandSlug, attributes }).map(
            ([name, value]) => ({ name, value }),
          ),
          ...(carSlug === null ? [] : [{ name: 'coche', value: carSlug }]),
        ]}
      />
    ) : null;

  // The counts line: one product count without a car; with one, fits, no data and hidden, then the page.
  const countsLine =
    carFit === null ? (
      category.pageCount > 1 ? (
        t('summaryPaged', counts)
      ) : (
        t('summary', counts)
      )
    ) : (
      <CountsLine
        parts={[
          tFit('countFits', { count: carFit.counts.fitsCount }),
          tFit('countUnknown', { count: countFormat.format(carFit.counts.unknownCount) }),
          tFit('countLeftOut', { count: carFit.counts.leftOutCount }),
          ...(category.pageCount > 1 ? [t('pageIndicator', counts)] : []),
        ]}
      />
    );

  // Both ways out drop the brand and every attribute, and keep the sort and the car (AC 27).
  const removeFilter = {
    href: withCar(categoryListingPath(category.slug, { sort }), carSlug),
    label: attributesActive ? t('filterNoMatchAction') : t('noMatchAction'),
  };

  // The filters: one view, drawn as the bar below 64rem and the column from 64rem. No group, no filters.
  const filtersHref = (selection: AttributeSelection) =>
    withCar(
      categoryListingPath(category.slug, { brand: selectedBrandSlug, sort, attributes: selection }),
      carSlug,
    );
  const filters =
    filter !== null && filter.groups.length > 0
      ? filtersView(t, filter, {
          href: filtersHref,
          removeAllHref: filtersHref(NO_ATTRIBUTE_SELECTION),
          formatCount: (count) => countFormat.format(count),
        })
      : null;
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
      // "Desde" only when the price is the lowest of several shops.
      priceFrom: product.offerCount >= 2 ? t('priceFrom') : null,
      price: formatEuroCents(product.lowestPriceCents),
      shopCount: tProduct('shopCount', { count: product.offerCount }),
      illustration: toIllustrationKey(product.categorySlug),
      fit:
        kind === null
          ? null
          : { kind, label: kind === 'fits' ? tFit('markFits') : tFit('markNoFit') },
      headingLevel: product.fitGroup === null ? (2 as const) : (3 as const),
    };
  };

  let listing;
  if (category.state === 'no-match') {
    // The attribute copy is true for any mix of brand and attributes; a brand alone keeps its own.
    listing = attributesActive ? (
      <CategoryEmpty
        heading={t('filterNoMatchHeading')}
        body={t('filterNoMatchBody')}
        action={removeFilter}
      />
    ) : (
      <CategoryEmpty heading={t('noMatchHeading')} body={t('noMatchBody')} action={removeFilter} />
    );
  } else if (category.state === 'all-left-out' && carFit !== null) {
    // Every product of the category or brand was hidden: the way out is another car (or no brand).
    const links = carLinks(car);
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
        body={tFit('allOutBody', { count: carFit.counts.leftOutCount })}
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

  // Panel, note, listing and pagination: beside the filters column when one is drawn, else as before.
  const results = (
    <>
      <CategoryResultsPanel brands={brands} count={countsLine} sort={sortControl} />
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
        <h1 className={styles.title}>{category.name}</h1>
        <p className={styles.note}>{tProduct('vatIncluded')}</p>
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
      {filters === null ? (
        results
      ) : (
        <>
          <FilterBar view={filters} />
          <div className={styles.withFilters}>
            <FilterColumn view={filters} />
            <div className={styles.results}>{results}</div>
          </div>
        </>
      )}
    </main>
  );
}
