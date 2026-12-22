import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { getCarControlProps } from '@/app/PublicChrome';
import { Breadcrumb } from '@/components/Breadcrumb';
import { CarNotice } from '@/components/CarNotice';
import { CategoryCarAction } from '@/components/CategoryCarAction';
import { CategoryEmpty } from '@/components/CategoryEmpty';
import { FilterNoMatchList } from '@/components/FilterNoMatchList';
import { filterEmptyCard } from '@/components/filter-empty-copy';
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
import { CompareProvider } from '@/components/CompareProvider';
import { CompareTick } from '@/components/CompareTick';
import { CountsLine } from '@/components/CountsLine';
import { DemoNotice } from '@/components/DemoNotice';
import { ListingCards } from '@/components/ListingCards';
import { ListingGroup, groupRuns } from '@/components/ListingGroup';
import { filterLeftOutText, filtersView, priceRangeAmounts } from '@/components/category-filter-copy';
import { comparePage, compareRecord, compareStrings, type CompareCopy } from '@/components/compare-copy';
import { listingCardProps, type ListingCardCopy } from '@/components/listing-card-copy';
import { groupCopy } from '@/components/listing-group-copy';
import type { OilRowFormat } from '@/components/oil-row-copy';
import { Pagination, type PaginationLink } from '@/components/Pagination';
import { ShopBar } from '@/components/ShopBar';
import { ShopStrip } from '@/components/ShopStrip';
import { chosenShops, shopBarView, shopStripView } from '@/components/shop-strip-copy';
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
  categoryFormFields,
  categoryListingPath,
  categoryPath,
  productPath,
  withCar,
  type CategoryListingState,
} from '@/server/catalogue/paths';
import { priceRangeKind } from '@/server/catalogue/price-range';
import { categoryListingSeo } from '@/server/catalogue/seo';
import { buildCardShopsView, shopInitials } from '@/server/catalogue/shop-lines';
import { formatVolumeMl } from '@/server/category-attributes';
import { goPath } from '@/server/clicks/go-path';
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
  // The same arguments as the page, so cache() shares the one read.
  const category = await loadCategoryPage(...categoryPageArgs(slug, query, selectedVehicleId(car)));
  if (category === null) return {};
  const t = await getTranslations('Category');
  const values = { category: category.name, page: category.page, siteName: getSiteName() };
  return {
    title: category.page > 1 ? t('metaTitlePaged', values) : t('metaTitle', values),
    description: t('metaDescription', { category: category.name }),
    ...categoryListingSeo(getPublicOrigin(), categoryPath(category.slug, category.page), {
      indexable: category.indexable,
      openedWithCar: openedWithCoche(car),
      empty: category.state !== 'results',
    }),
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
  const [t, tFit, tProduct, tDemo, tCar, tCompare, subcategories, carProps] = await Promise.all([
    getTranslations('Category'),
    getTranslations('Fit'),
    getTranslations('Product'),
    getTranslations('DemoNotice'),
    getTranslations('Car'),
    getTranslations('Compare'),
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
  // as the current page. Always drawn, a root included. Every link keeps the car. Below 40rem it is one back
  // link to the parent, the current page visually hidden (S20.5 AC 16, 17).
  const breadcrumb = (
    <Breadcrumb
      backLink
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
  // The chosen shops (S19.12): the valid ones the loader kept, as slugs; every link but the clearing ones keeps
  // them (D11). The listing builder sorts them. The no-fit line names them when there is one (#601 D-6).
  const shops = chosenShops(category.shops);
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
            <CategoryFitLine
              state="none"
              lead={
                shops.length > 0
                  ? t('fitLineNoneShops', { car: car.vehicle.name, count: shops.length })
                  : t('fitLineNone', { car: car.vehicle.name })
              }
              action={action}
            />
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
  // This listing without its page: what every link keeps unless it changes it. The range is the loader's, never a
  // typed text, so a bad price value reaches no link (S17.7 AC 37). A page below 2 is the clean path.
  const price = category.priceRange;
  const listingState = { brand: selectedBrandSlug, sort, attributes, shops, price };
  const listingHref = (change: CategoryListingState) =>
    withCar(categoryListingPath(category.slug, { ...listingState, ...change }), carSlug);
  const pageHref = (page: number) => listingHref({ page });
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
  // the other selections and the car and dropping the page; the default sort is the clean address. The loader
  // already fell back for a sort the category does not offer. Nothing to sort with no results.
  const hasResults = category.state === 'results';
  const sortControl = hasResults ? (
    <CategorySort
      label={t('sortLabel')}
      options={category.sorts.map((option) => ({
        key: sortParamValue(option),
        href: listingHref({ sort: option }),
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

  // The count (D8b; S20.5 AC 21 to 23): without a car the meta line under the h1 says the count and the VAT
  // statement in one line, and the toolbar draws none; with a car the meta line is the VAT sentence alone and the
  // counts line (fits, no data, hidden) sits under the toolbar. Neither carries the page: "Página n de m" is the
  // pagination's (AC 33).
  const metaCount =
    hasResults && carFit === null ? t('metaCount', countArgs(category.productCount)) : null;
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

  // Listing with no brand, attribute, shop or price range, keeping the sort and the car: the empty states' way out
  // and every "Borrar filtros" (AC 24, 27; S19.5 AC 20 to 22).
  const clearedHref = withCar(categoryListingPath(category.slug, { sort }), carSlug);
  const removeFilter = {
    href: clearedHref,
    label: attributesActive ? t('filterNoMatchAction') : t('noMatchAction'),
  };

  // The panel: one view, Precio, the brand, the attributes, then the Tienda group last when it draws (#601 D-8), drawn as the popover sheet below 64rem and the column from 64rem,
  // and its strip above the toolbar. Null when no group draws: no panel, no strip, no button (AC 3).
  // Every link keeps the selections it does not change, the sort and the car, and drops the page.
  const brandHref = (brandSlug: string | null) => listingHref({ brand: brandSlug });
  const attributeHref = (selection: AttributeSelection) => listingHref({ attributes: selection });
  // The listing with these chosen shops (S19.12, D11): a strip card's and a Tienda chip's toggle, and with none
  // "Ver todas las tiendas"; the other selections, the sort and the car kept, the page dropped.
  const shopsHref = (slugs: readonly string[]) => listingHref({ shops: slugs });
  const panel = filtersView(
    t,
    {
      brands: category.brands,
      selectedBrand: category.selectedBrand,
      attributes: filter,
      shops: { list: category.shops, href: shopsHref },
      price: {
        query: query.price,
        range: price,
        bounds: category.priceBounds,
        action: categoryPath(category.slug),
        hidden: categoryFormFields(listingState, carSlug),
        removeHref: listingHref({ price: null }),
      },
    },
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

  // The card of one product (S19.6): the one mapping both listing pages share, over the shops view of its lines.
  // A card with a fit group sits in a listing group: h3 title, and the mark its group gives.
  const cardCopy: ListingCardCopy = {
    t,
    tProduct,
    tFit,
    format: OIL_FORMAT,
    goHref: goPath,
    productHref: (productSlug) => withCar(productPath(productSlug), carSlug),
  };
  // S19.7: the compare island, on a category page only (a group page gets null, D-3 Q5). One record per card, once
  // for the page; the tick receives only the product's slug (AC 48).
  const compare = comparePage(category, cardCopy.productHref, panel !== null);
  const compareCopy: CompareCopy = { t: tCompare, tCategory: t, tProduct, format: OIL_FORMAT, goHref: goPath };
  const toCard = (product: (typeof category.products)[number]) => ({
    key: product.slug,
    headingLevel: product.fitGroup === null ? (2 as const) : (3 as const),
    ...listingCardProps(product, buildCardShopsView(product), cardCopy),
    ...(compare === null ? {} : { compareTick: <CompareTick productSlug={product.slug} /> }),
  });

  // The shop strip and the bar (S19.12, D10): from the one shop list, so their names and counts agree. The strip
  // title names the engine-oil products when the category has that filter set, which is when the loader gives
  // it an attribute filter; never by its address.
  const shopStrip = shopStripView(t, category.shops, {
    oil: filter !== null,
    initials: shopInitials,
    shopsHref,
  });
  const shopBar = shopBarView(t, category.shops, shopsHref([]));

  // The filter-empty card (S20.8 AC 18 to 22): its plural counts the strip's chips, and from two it lists them.
  const emptyCard = filterEmptyCard(panel?.active?.chips ?? []);
  const removals = <FilterNoMatchList links={emptyCard.links} />;

  let listing;
  if (category.state === 'price-no-match' && price !== null) {
    // The range alone left nothing (S17.7 AC 49, 50): the heading by its shape, and the category's scale when it has one.
    const bounds = category.priceBounds;
    listing = (
      <CategoryEmpty
        heading={t('priceNoMatchHeading', { kind: priceRangeKind(price), ...priceRangeAmounts(price) })}
        body={
          bounds === null
            ? t('priceNoMatchBody')
            : t('priceNoMatchBodyRange', {
                min: formatEuroCents(bounds.minCents),
                max: formatEuroCents(bounds.maxCents),
              })
        }
        action={removeFilter}
      >
        {removals}
      </CategoryEmpty>
    );
  } else if (category.state === 'no-match') {
    // Reached with an attribute selection (S17.5, #518), or a price range beside a brand, an attribute or a car (S17.7 AC 51).
    listing = (
      <CategoryEmpty
        heading={t('filterNoMatchHeading')}
        body={t('filterNoMatchBody', { count: emptyCard.count })}
        action={removeFilter}
      >
        {removals}
      </CategoryEmpty>
    );
  } else if (category.state === 'shop-no-match') {
    // The list holds products, but none sold by a chosen shop (S19.12 AC 42): the strip, the bar and the panel
    // stay so each choice can be undone; the way out clears every selection.
    listing = (
      <CategoryEmpty
        heading={t('shopNoMatchHeading')}
        body={price === null ? t('shopNoMatchBody') : t('priceShopNoMatchBody')}
        action={{ href: clearedHref, label: t('filterNoMatchAction') }}
      >
        {removals}
      </CategoryEmpty>
    );
  } else if (category.state === 'all-left-out' && carFit !== null) {
    // Every product of the category or brand was hidden: the way out is another car (or no brand).
    const links = carLinks(car, categoryOwnPath(category));
    const changeCar = {
      href: links.change ?? links.select,
      label: tFit('changeCar'),
      testId: 'fit-change-car',
    };
    // With a brand, an attribute selection or a price range the first way out removes them (D-11 of the design; S17.7 AC 53).
    const narrowed = selectedBrandSlug !== null || attributesActive || price !== null;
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
        {/* No "No hay productos compatibles" note: the fit line above already says it (S20.5 AC 29). */}
        {runs.map((run) => (
          <ListingGroup
            key={run.group}
            group={run.group}
            {...groupCopy(tFit, run.group, carFit.name, null)}
          >
            <ListingCards cards={run.items.map(toCard)} />
          </ListingGroup>
        ))}
      </>
    );
  } else {
    listing = <ListingCards cards={category.products.map(toCard)} />;
  }

  // The shop strip and the shop bar (S19.12, 03-ux § 4), the filter strip, the toolbar, the sheet (the toolbar's next sibling, D7b), the car counts line, the sort note, the left-out
  // note, the listing and the pagination (D8a): beside the panel's column when one is drawn, else full width.
  const results = (
    <>
      {shopStrip === null ? null : <ShopStrip view={shopStrip} />}
      {shopBar === null ? null : <ShopBar view={shopBar} />}
      {panel === null ? null : <FilterStrip view={panel} />}
      <CategoryToolbar
        filters={panel === null ? null : <FilterSheetButton view={panel} />}
        sort={sortControl}
        count={null}
      />
      {panel === null ? null : <FilterSheet view={panel} />}
      {sortControl === null ? null : <CategorySortScroll toolbarId={CATEGORY_TOOLBAR_ID} />}
      {carCountsLine}
      {sortNote}
      {note}
      {compare === null ? (
        listing
      ) : (
        <CompareProvider
          page={compare}
          records={category.products.map((product) => compareRecord(product, compareCopy))}
          strings={compareStrings(tCompare)}
        >
          {listing}
        </CompareProvider>
      )}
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
      {category.demoOnly && <DemoNotice text={tDemo('body')} short={tDemo('short')} />}
      {breadcrumb}
      <div className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        {metaCount === null ? (
          <p className={styles.note}>{tProduct('vatIncluded')}</p>
        ) : (
          <p className={styles.note} data-testid="category-summary">
            {metaCount}
          </p>
        )}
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
