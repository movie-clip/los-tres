import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { BestPriceBar } from '@/components/BestPriceBar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { illustrationLabelKey, toIllustrationKey } from '@/components/CategoryIllustration';
import { CarNotice } from '@/components/CarNotice';
import { DemoNotice } from '@/components/DemoNotice';
import { FitBanner } from '@/components/FitBanner';
import { JsonLd } from '@/components/JsonLd';
import { APPROVALS_VISIBLE, type ProductAttributeRow } from '@/components/ProductAttributes';
import { isShortDescription, ProductDescription } from '@/components/ProductDescription';
import type { ProductGridItem } from '@/components/ProductGrid';
import { FactPrice, ProductHero, type ProductTag } from '@/components/ProductHero';
import { ProductShops, SpreadAmount, type ProductShopsProps } from '@/components/ProductShops';
import { ProductTitle } from '@/components/ProductTitle';
import { SimilarProducts } from '@/components/SimilarProducts';
import { VehicleList } from '@/components/VehicleList';
import { BEST_LINE_ID } from '@/components/best-price-bar';
import { oilRowTags, perLitreCopy, type OilRowFormat } from '@/components/oil-row-copy';
import { VEHICLE_LIST_VISIBLE, type VehicleListRow } from '@/components/vehicle-list-groups';
import { getPublicOrigin, getSiteName } from '@/config/site';
import { getCarContext, openedWithCoche, selectedSlug } from '@/server/car/context';
import { categoryPath, productPath, withCar } from '@/server/catalogue/paths';
import { getProductFit, type ProductFitBanner } from '@/server/catalogue/product-fit';
import { buildProductJsonLd } from '@/server/catalogue/product-jsonld';
import { priceAge } from '@/server/catalogue/price-age';
import { getPublicProductBySlug } from '@/server/catalogue/product-page';
import { buildShopsView } from '@/server/catalogue/shop-lines';
import { getSimilarProducts } from '@/server/catalogue/similar-products';
import { pageSeo } from '@/server/catalogue/seo';
import { formatVolumeMl } from '@/server/category-attributes';
import { goPath } from '@/server/clicks/go-path';
import { formatEuroCents } from '@/server/money';

import styles from './page.module.css';

export const dynamic = 'force-dynamic';

// The two formatters of the engine-oil strings, for the hero and the similar rows, as on the category page (S17.2).
const OIL_FORMAT: OilRowFormat = { euros: formatEuroCents, volume: formatVolumeMl };

// One database read per request, shared by generateMetadata and the page.
const load = cache(getPublicProductBySlug);

type ProductPageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await load(slug);
  if (product === null) return {};
  const [t, car] = await Promise.all([getTranslations('Product'), getCarContext()]);
  return {
    title: t('metaTitle', { title: product.title, siteName: getSiteName() }),
    description: t('metaDescription', { title: product.title }),
    ...pageSeo(
      getPublicOrigin(),
      productPath(product.slug),
      product.indexable && !openedWithCoche(car),
    ),
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = await load(slug);
  if (product === null) notFound();
  // Read once per request, for the note's price age (S19.13); the age rule itself reads no clock.
  const now = new Date();

  const [t, tCategory, tDemo, tCar, tFit, tProductFit, tPicker, car] = await Promise.all([
    getTranslations('Product'),
    getTranslations('Category'),
    getTranslations('DemoNotice'),
    getTranslations('Car'),
    getTranslations('Fit'),
    getTranslations('ProductFit'),
    getTranslations('CarPicker'),
    getCarContext(),
  ]);

  // The product is public here, so the fit read and the similar read may run, side by
  // side (S17.3 DL-9; never in generateMetadata). Neither throws: a failed fit read comes
  // back as 'unchecked', a failed similar read as [] (no block). Fit is null (no banner)
  // unless a car is selected; the similar rows take no car.
  const [fit, similar] = await Promise.all([
    getProductFit(product.slug, car),
    getSimilarProducts(product.slug),
  ]);
  const carName = car.state === 'selected' ? car.vehicle.name : '';
  const bannerText: Record<ProductFitBanner, string> = {
    fits: tProductFit('bannerFits', { car: carName }),
    'no-fit': tProductFit('bannerNoFit', { car: carName }),
    unknown: tProductFit('bannerUnknown'),
    unchecked: tProductFit('bannerUnchecked'),
  };

  // The vehicle rows, finished here: [] for no counted fitment and for a failed read,
  // and the page draws no card for either. Each href carries the row's own vehicle in
  // `coche`, whatever car is selected; the tag compares slugs from the car context.
  const selected = selectedSlug(car);
  const vehicleRows: VehicleListRow[] = (fit.vehicles ?? []).map((vehicle) => ({
    key: vehicle.slug,
    groupKey: vehicle.modelSlug,
    groupName: tProductFit('groupName', {
      make: vehicle.make,
      model: vehicle.model,
      generation: vehicle.generation,
    })
      .replace(/\s+/g, ' ')
      .trim(),
    engine: vehicle.engine,
    detail: tProductFit('rowDetail', {
      fuelPower: tPicker('engineDetail', {
        fuel: tPicker(`fuel.${vehicle.fuel}`),
        power: String(vehicle.powerCv),
      }),
      years:
        vehicle.yearTo === null
          ? tPicker('yearsOngoing', { from: String(vehicle.yearFrom) })
          : tPicker('years', { from: String(vehicle.yearFrom), to: String(vehicle.yearTo) }),
    }),
    href: withCar(categoryPath(product.categorySlug), vehicle.slug),
    isSelectedCar: selected !== null && vehicle.slug === selected,
  }));
  const hiddenVehicles = vehicleRows.length - VEHICLE_LIST_VISIBLE;

  // The product's category drawing: its own, or the generic one with its own label (S18.3, AC 47).
  const illustration = toIllustrationKey(product.categorySlug);
  const imageLabel = t(illustrationLabelKey(illustration));

  // The similar rows (S17.3), finished here like the category page's cards: h3 titles
  // under the block's h2, no fit mark, and the selected car in each link only.
  const similarCards: ProductGridItem[] = similar.map((row) => ({
    key: row.slug,
    href: withCar(productPath(row.slug), selected),
    title: row.title,
    brand: row.brand,
    spec: row.partNumber === null ? null : tCategory('specRef', { partNumber: row.partNumber }),
    // "Desde" only when the price is the lowest of several offers, as on category rows.
    priceFrom: row.offerCount >= 2 ? tCategory('priceFrom') : null,
    price: formatEuroCents(row.lowestPriceCents),
    // The chip counts distinct shops here (D-2, AC 16).
    shopCount: t('shopCount', { count: row.shopCount }),
    illustration: toIllustrationKey(row.categorySlug),
    fit: null,
    headingLevel: 3,
    // Engine oil only: the tags and the per-litre of the row (null unless the row's category has the engine-oil filter set).
    tags: oilRowTags(tCategory, row.oil, OIL_FORMAT),
    perLitre: perLitreCopy(tCategory, row.oil?.pricePerLitreCents ?? null, OIL_FORMAT),
  }));

  // Where to buy (S19.13): the view is derived from the public rows only; the best flag is the server's.
  // Every amount is formatted here; the components draw strings and never compare prices.
  const view = buildShopsView(product);

  // The card's tags (S19.13, AC 10, 11), in the spec's order, each only when held: the compatible tag only
  // with a selected car and a real fit; the engine-oil values only where the reader returned attributes (an
  // engine-oil filter set); the per-litre figure of the lowest price only with a held volume (S17.2).
  const attributes = product.attributes;
  const tagItems: ProductTag[] = [];
  if (fit.banner === 'fits' && car.state === 'selected') {
    tagItems.push({ key: 'fits', text: t('cardFitsTag', { car: carName }), spoken: null, tone: 'fits' });
  }
  if (attributes !== null) {
    if (attributes.viscosity !== null) {
      tagItems.push({ key: 'viscosity', text: attributes.viscosity, spoken: null, tone: 'plain' });
    }
    if (attributes.volume !== null) {
      tagItems.push({ key: 'volume', text: attributes.volume, spoken: null, tone: 'plain' });
    }
    if (attributes.acea !== null && attributes.acea.length > 0) {
      // Every held token: the category row's cap of three is not applied here.
      const text = tCategory('tagAcea', { tokens: attributes.acea.join(', ') });
      tagItems.push({ key: 'acea', text, spoken: null, tone: 'plain' });
    }
    if (attributes.oilType !== null) {
      tagItems.push({ key: 'oilType', text: t(`oilType.${attributes.oilType}`), spoken: null, tone: 'plain' });
    }
  }
  const perLitre = perLitreCopy(tCategory, product.pricePerLitreCents, OIL_FORMAT);
  if (perLitre !== null) {
    tagItems.push({ key: 'perLitre', text: perLitre.text, spoken: perLitre.spoken, tone: 'price' });
  }

  // The card's facts (S19.13, AC 12), in the spec's order, each only when held: Homologaciones, "Desde" (two
  // or more lines; the first line's price and shop), Referencia, EAN. A null one is left out, never shown empty.
  const facts: ProductAttributeRow[] = [];
  if (attributes !== null && attributes.approvals !== null) {
    const hiddenApprovals = attributes.approvals.length - APPROVALS_VISIBLE;
    facts.push({
      key: 'approvals',
      kind: 'list',
      label: t('attributeLabel.approvals'),
      items: attributes.approvals,
      moreLabel: hiddenApprovals > 0 ? t('approvalsMore', { count: hiddenApprovals }) : null,
      fewerLabel: t('approvalsFewer'),
    });
  }
  if (view.from !== null) {
    facts.push({
      key: 'from',
      kind: 'from',
      label: t('factFrom'),
      // The argument is `amount` inside the tag `price`: a rich tag and its argument cannot share a name.
      value: t.rich('factFromValue', {
        amount: formatEuroCents(view.from.priceCents),
        shopName: view.from.shopName,
        price: (chunks) => <FactPrice>{chunks}</FactPrice>,
      }),
    });
  }
  if (product.partNumber !== null) {
    facts.push({ key: 'partNumber', kind: 'mono', label: t('partNumber'), value: product.partNumber });
  }
  if (product.ean !== null) facts.push({ key: 'ean', kind: 'mono', label: t('ean'), value: product.ean });

  const fitBanner =
    fit.banner === null ? null : (
      <FitBanner
        kind={fit.banner}
        text={bannerText[fit.banner]}
        help={fit.banner === 'unknown' ? tFit('unknownHelp') : null}
        link={
          fit.banner === 'no-fit' && car.state === 'selected'
            ? {
                href: withCar(categoryPath(product.categorySlug), car.vehicle.slug),
                label: tProductFit('bannerNoFitLink'),
              }
            : null
        }
      />
    );
  const spread: ProductShopsProps['spread'] =
    view.spread.kind === 'amount'
      ? {
          kind: 'amount',
          text: t.rich('spread', {
            saving: formatEuroCents(view.spread.cents),
            amount: (chunks) => <SpreadAmount>{chunks}</SpreadAmount>,
          }),
        }
      : view.spread.kind === 'same'
        ? { kind: 'same', text: t('samePrice') }
        : null;
  const age = priceAge(view.oldestUpdatedAt, now);
  const ageText =
    age.kind === 'now'
      ? t('ageNow')
      : age.kind === 'minutes'
        ? t('ageMinutes', { count: age.count })
        : age.kind === 'hours'
          ? t('ageHours', { count: age.count })
          : t('ageDate', { date: age.date });
  const shopLines: ProductShopsProps['lines'] = view.lines.map((line) => {
    const goToShop = t('goToShop', { shopName: line.shopName });
    const difference =
      line.differenceCents === null ? null : formatEuroCents(line.differenceCents);
    return {
      size: 'large',
      emphasis: line.emphasis,
      shopName: line.shopName,
      initials: line.initials,
      price: formatEuroCents(line.priceCents),
      priceCents: line.priceCents,
      difference:
        difference === null
          ? null
          : {
              text: t('difference', { amount: difference }),
              spoken: t('differenceSpoken', { amount: difference }),
            },
      tagLabel: t('cheapestTag'),
      link: { href: goPath(line.offerId), accessibleName: goToShop, label: goToShop },
      // The phone's bar watches the first best line by this id (T19.13.3); no other line carries it.
      ...(line.offerId === view.firstBest?.offerId ? { id: BEST_LINE_ID } : {}),
    };
  });
  // The bar names the first best line and reuses that line's link as built above (D-5); no best line, no bar (AC 38).
  const firstBestLine = shopLines.find((line) => line.id === BEST_LINE_ID) ?? null;

  // Null when no offer is visible: then no script tag is rendered at all.
  const jsonLd = buildProductJsonLd(product);

  // A short description sits in the right column under the shops; a long one keeps its card after the vehicle
  // list (US-20.7 ACs 13, 15, D-9). One element, placed at one of two fixed places.
  const description =
    product.description === null ? null : (
      <ProductDescription heading={t('descriptionHeading')} text={product.description} />
    );
  const shortDescription = product.description !== null && isShortDescription(product.description);

  return (
    <>
      {jsonLd !== null && <JsonLd data={jsonLd} />}
      <main className="page">
        {car.state === 'unrecognised' && <CarNotice text={tCar('unknownNotice')} />}
        {product.demoOnly && <DemoNotice text={tDemo('body')} />}
        <Breadcrumb
          label={t('breadcrumbLabel')}
          items={[
            { name: t('breadcrumbHome'), href: withCar('/', selected) },
            ...product.categoryTrail.map((crumb) => ({
              name: crumb.name,
              href: withCar(categoryPath(crumb.slug), selected),
            })),
          ]}
          current={product.title}
          trailingSeparator
        />
        <div className={styles.stack}>
          {/* The title block (US-20.7): the brand and the one h1, above everything else of the stack. */}
          <ProductTitle title={product.title} brand={product.brand} />
          {/* "Does not fit" stops the visitor before the shops: above the columns (D-4); the
              other kinds sit in the right column under the shops (US-20.7). Sibling
              conditionals at fixed places. */}
          {fit.banner === 'no-fit' && fitBanner}
          <div className={styles.columns}>
            <div className={styles.card}>
              <ProductHero
                imageLabel={imageLabel}
                illustration={illustration}
                tags={tagItems.length === 0 ? null : { label: t('tagsLabel'), items: tagItems }}
                facts={facts}
                factsToggle={{ show: t('factsShow'), hide: t('factsHide') }}
              />
            </div>
            <div className={styles.shops}>
              <ProductShops
                heading={t('offersHeading')}
                count={t('shopCount', { count: product.shopCount })}
                spread={spread}
                lines={shopLines}
                note={t('note', { count: shopLines.length, age: ageText })}
              />
              {fit.banner !== null && fit.banner !== 'no-fit' && fitBanner}
              {shortDescription && description}
            </div>
          </div>
          {vehicleRows.length > 0 && (
            <VehicleList
              heading={tProductFit('listHeading')}
              help={tProductFit('listHelp')}
              rows={vehicleRows}
              yourCarLabel={tProductFit('yourCar')}
              moreLabel={
                hiddenVehicles > 0 ? tProductFit('moreVehicles', { count: hiddenVehicles }) : null
              }
              fewerLabel={tProductFit('fewerVehicles')}
            />
          )}
          {!shortDescription && description}
          {similarCards.length > 0 && (
            <SimilarProducts heading={t('similarHeading')} cards={similarCards} />
          )}
        </div>
        {/* The phone's best-price bar: a client island that draws nothing on the server (AC 40). */}
        {view.firstBest !== null && firstBestLine !== null && (
          <BestPriceBar
            caption={t('barCaption', { shopName: view.firstBest.shopName })}
            price={firstBestLine.price}
            link={firstBestLine.link}
          />
        )}
      </main>
    </>
  );
}
