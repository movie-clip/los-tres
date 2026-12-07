import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Breadcrumb } from '@/components/Breadcrumb';
import { illustrationLabelKey, toIllustrationKey } from '@/components/CategoryIllustration';
import { CarNotice } from '@/components/CarNotice';
import { DemoNotice } from '@/components/DemoNotice';
import { FitBanner } from '@/components/FitBanner';
import { JsonLd } from '@/components/JsonLd';
import {
  APPROVALS_VISIBLE,
  ProductAttributes,
  type ProductAttributeRow,
} from '@/components/ProductAttributes';
import { ProductDescription } from '@/components/ProductDescription';
import type { ProductGridItem } from '@/components/ProductGrid';
import { ProductHero, type ProductDetail, type ProductHeroProps } from '@/components/ProductHero';
import { ProductShops, SpreadAmount, type ProductShopsProps } from '@/components/ProductShops';
import { SimilarProducts } from '@/components/SimilarProducts';
import { VehicleList } from '@/components/VehicleList';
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

  // A null detail is left out entirely, never shown as empty.
  const details: ProductDetail[] = [];
  if (product.partNumber !== null) {
    details.push({ label: t('partNumber'), value: product.partNumber });
  }
  if (product.ean !== null) details.push({ label: t('ean'), value: product.ean });

  // The attribute rows, finished here, in the spec's order; an absent attribute draws
  // no row. The reader returns null unless the category has the engine-oil filter set, and when none is held,
  // and then the page draws no card.
  const attributes = product.attributes;
  const attributeRows: ProductAttributeRow[] = [];
  if (attributes !== null) {
    if (attributes.viscosity !== null) {
      attributeRows.push({
        key: 'viscosity',
        kind: 'value',
        label: t('attributeLabel.viscosity'),
        value: attributes.viscosity,
      });
    }
    if (attributes.volume !== null) {
      attributeRows.push({
        key: 'volume',
        kind: 'value',
        label: t('attributeLabel.volume'),
        value: attributes.volume,
      });
    }
    if (attributes.acea !== null) {
      attributeRows.push({
        key: 'acea',
        kind: 'tokens',
        label: t('attributeLabel.acea'),
        tokens: attributes.acea,
      });
    }
    if (attributes.oilType !== null) {
      attributeRows.push({
        key: 'oilType',
        kind: 'value',
        label: t('attributeLabel.oilType'),
        value: t(`oilType.${attributes.oilType}`),
      });
    }
    if (attributes.approvals !== null) {
      const hiddenApprovals = attributes.approvals.length - APPROVALS_VISIBLE;
      attributeRows.push({
        key: 'approvals',
        kind: 'list',
        label: t('attributeLabel.approvals'),
        items: attributes.approvals,
        moreLabel: hiddenApprovals > 0 ? t('approvalsMore', { count: hiddenApprovals }) : null,
        fewerLabel: t('approvalsFewer'),
      });
    }
  }

  // The product's category drawing: its own, or the generic one with its own label (S18.3, AC 47).
  const illustration = toIllustrationKey(product.categorySlug);
  const imageLabel = t(illustrationLabelKey(illustration));

  // The shops in the hero (S17.3, D-16): one shop keeps the chip; two or more get the
  // summary line instead, with the saving when the shop prices differ. Zero is never
  // formatted: equal prices read "todas al mismo precio".
  const shops: ProductHeroProps['shops'] =
    product.savingCents === null
      ? { kind: 'chip', text: t('shopCount', { count: product.shopCount }) }
      : product.savingCents > 0
        ? {
            kind: 'line',
            text: t('savingLine', {
              count: product.shopCount,
              saving: formatEuroCents(product.savingCents),
            }),
          }
        : { kind: 'line', text: t('samePriceLine', { count: product.shopCount }) };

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

  // The engine-oil card: only on a category with the engine-oil filter set and an attribute held. With it, from
  // 64rem it is a column beside the hero, banner and offers (S17.3, D-20, D-26, D-30).
  const withCard = attributeRows.length > 0;

  // Where to buy (S19.13): the view is derived from the public rows only; the best flag is the server's.
  // Every amount is formatted here; the components draw strings and never compare prices.
  const view = buildShopsView(product);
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
    };
  });

  // Null when no offer is visible: then no script tag is rendered at all.
  const jsonLd = buildProductJsonLd(product);

  return (
    <>
      {jsonLd !== null && <JsonLd data={jsonLd} />}
      <main className="page">
        {car.state === 'unrecognised' && <CarNotice text={tCar('unknownNotice')} />}
        {product.demoOnly && <DemoNotice text={tDemo('body')} />}
        <Breadcrumb
          label={t('breadcrumbLabel')}
          items={product.categoryTrail.map((crumb) => ({
            name: crumb.name,
            href: withCar(categoryPath(crumb.slug), selectedSlug(car)),
          }))}
        />
        <div className={withCard ? `${styles.layout} ${styles.withCard}` : styles.layout}>
          <div className={styles.lead}>
            <ProductHero
              title={product.title}
              brand={product.brand}
              imageLabel={imageLabel}
              illustration={illustration}
              details={details}
              priceLabel={product.offers.length >= 2 ? tCategory('priceFrom') : null}
              price={formatEuroCents(product.offers[0].priceCents)}
              shops={shops}
              vatNote={t('vatIncluded')}
              // The per-litre of the lowest price: engine oil with a volume only, else no line (S17.2).
              perLitre={perLitreCopy(tCategory, product.pricePerLitreCents, OIL_FORMAT)}
              stackOnWide={withCard}
            />
            {fit.banner !== null && (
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
            )}
            <ProductShops
              heading={t('offersHeading')}
              count={t('shopCount', { count: product.shopCount })}
              spread={spread}
              lines={shopLines}
              note={t('note', { count: shopLines.length, age: ageText })}
            />
          </div>
          {withCard && (
            <div className={styles.side}>
              <ProductAttributes heading={t('attributesHeading')} rows={attributeRows} />
            </div>
          )}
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
          {product.description !== null ? (
            <ProductDescription
              heading={t('descriptionHeading')}
              text={product.description}
            />
          ) : null}
          {similarCards.length > 0 && (
            <SimilarProducts heading={t('similarHeading')} cards={similarCards} />
          )}
        </div>
      </main>
    </>
  );
}
