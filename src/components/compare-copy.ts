import type { CategoryPageCard, PublicCategoryPage } from '@/server/catalogue/category-page';

import { toIllustrationKey } from './CategoryIllustration';
import type { CompareLineKey, ComparePage, CompareRecord } from './compare-view';
import type { OilRowFormat } from './oil-row-copy';

/**
 * S19.7: the server side of the compare island (04-design § Client and server split). Runs in the category page,
 * script-free like listing-card-copy.ts: it builds every string and the integers the winner rule needs, so the
 * client formats nothing. Imports only types from src/server; the page passes the writers.
 */

type Values = Record<string, string | number>;

export type CompareKey =
  | 'tickLabel'
  | 'tickLabelOn'
  | 'tickLabelFull'
  | 'tickName'
  | 'tickNameOn'
  | 'tickNameFull'
  | 'trayName'
  | 'trayOne'
  | 'trayCount'
  | 'trayOffList'
  | 'trayJoin'
  | 'traySlotRemove'
  | 'trayOpen'
  | 'trayOpenName'
  | 'trayStatus'
  | 'viewTitle'
  | 'viewName'
  | 'viewCount'
  | 'viewClose'
  | 'viewCloseName'
  | 'viewTableName'
  | 'viewCornerHead'
  | 'viewGo'
  | 'viewGoName'
  | 'viewRemove'
  | 'viewRemoveName'
  | 'viewRemoved'
  | 'viewShopFilterNote'
  | 'viewNote'
  | 'lineBestPrice'
  | 'linePerLitre'
  | 'lineShops'
  | 'lineViscosity'
  | 'lineAcea'
  | 'lineType'
  | 'lineApprovals'
  | 'valueAtShop'
  | 'valueAcea'
  | 'valueApprovalsCount'
  | 'valueMissing'
  | 'winPrice'
  | 'winPerLitre'
  | 'winShops'
  | 'winApprovals';

/** The Compare messages, as `getTranslations('Compare')` gives them. */
export type CompareTranslator = (key: CompareKey, values?: Values) => string;
/** The Category per-litre keys the card already uses (reused, 02-ux § 6). */
export type CompareCategoryTranslator = (key: 'pricePerLitre' | 'pricePerLitreSpoken', values?: Values) => string;
/** Product.shopCount and Product.oilType.<key> (reused). */
export type CompareProductTranslator = (
  key: 'shopCount' | 'oilType.synthetic' | 'oilType.semi-synthetic' | 'oilType.mineral',
  values?: Values,
) => string;

export type CompareCopy = {
  t: CompareTranslator;
  tCategory: CompareCategoryTranslator;
  tProduct: CompareProductTranslator;
  format: OilRowFormat;
  /** goPath. */
  goHref: (offerId: number) => string;
};

/** Text indexed by the pick count, 0 to 3 (index 0 is never read). */
export type ByCount = readonly [string, string, string, string];

/**
 * Every string of the tick, the tray and the view, finished once per page. A text that names a product or a shop
 * is a template whose only placeholders are {title} and {shop}, filled by fillSlots on the client.
 */
export type CompareStrings = {
  tick: { label: string; labelOn: string; labelFull: string; name: string; nameOn: string; nameFull: string };
  tray: {
    name: string;
    /** captions[n][off]: the caption with n picks of which off are not on this page. */
    captions: readonly (readonly string[])[];
    slotRemove: string;
    open: string;
    openName: ByCount;
    status: ByCount;
  };
  view: {
    title: string;
    name: ByCount;
    count: ByCount;
    close: string;
    closeName: string;
    tableName: string;
    cornerHead: string;
    go: string;
    goName: string;
    remove: string;
    removeName: string;
    /** After "Quitar", two picks are left. */
    removed: string;
    shopFilterNote: string;
    note: string;
    lines: Record<CompareLineKey, string>;
    missing: string;
    atShop: string;
    win: { 'best-price': string; 'per-litre': string; shops: string; approvals: string };
  };
};

const TITLE = { title: '{title}' };
const counts = (text: (count: number) => string): ByCount => ['', text(1), text(2), text(3)];

export function compareStrings(t: CompareTranslator): CompareStrings {
  const captionOf = (picks: number, off: number) => {
    const head = picks === 1 ? t('trayOne') : t('trayCount', { count: picks });
    return off === 0 ? head : t('trayJoin', { first: head, second: t('trayOffList', { count: off }) });
  };
  return {
    tick: {
      label: t('tickLabel'),
      labelOn: t('tickLabelOn'),
      labelFull: t('tickLabelFull'),
      name: t('tickName', TITLE),
      nameOn: t('tickNameOn', TITLE),
      nameFull: t('tickNameFull', TITLE),
    },
    tray: {
      name: t('trayName'),
      captions: [0, 1, 2, 3].map((picks) => Array.from({ length: picks + 1 }, (_, off) => (picks === 0 ? '' : captionOf(picks, off)))),
      slotRemove: t('traySlotRemove', TITLE),
      open: t('trayOpen'),
      openName: counts((count) => t('trayOpenName', { count })),
      status: counts((count) => t('trayStatus', { count })),
    },
    view: {
      title: t('viewTitle'),
      name: counts((count) => t('viewName', { count })),
      count: counts((count) => t('viewCount', { count })),
      close: t('viewClose'),
      closeName: t('viewCloseName'),
      tableName: t('viewTableName'),
      cornerHead: t('viewCornerHead'),
      go: t('viewGo'),
      goName: t('viewGoName', { shop: '{shop}' }),
      remove: t('viewRemove'),
      removeName: t('viewRemoveName', TITLE),
      removed: t('viewRemoved', { ...TITLE, count: 2 }),
      shopFilterNote: t('viewShopFilterNote'),
      note: t('viewNote'),
      lines: {
        'best-price': t('lineBestPrice'),
        'per-litre': t('linePerLitre'),
        shops: t('lineShops'),
        viscosity: t('lineViscosity'),
        acea: t('lineAcea'),
        type: t('lineType'),
        approvals: t('lineApprovals'),
      },
      missing: t('valueMissing'),
      atShop: t('valueAtShop', { shop: '{shop}' }),
      win: {
        'best-price': t('winPrice'),
        'per-litre': t('winPerLitre'),
        shops: t('winShops'),
        approvals: t('winApprovals'),
      },
    },
  };
}

/** The compare record of one card (AC 38 to 41, 48): display text plus the integers the winner rule reads. */
export function compareRecord(product: CategoryPageCard, copy: CompareCopy): CompareRecord {
  const { t, tCategory, tProduct, format } = copy;
  const oil = product.oil;
  const detail = product.compare.oilDetail;
  const perLitre = oil?.pricePerLitreCents ?? null;
  const approvals = detail?.approvals ?? null;
  return {
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    illustration: toIllustrationKey(product.categorySlug),
    priceCents: product.lowestPriceCents,
    priceText: format.euros(product.lowestPriceCents),
    shopName: product.compare.lowestOffer.shopName,
    goHref: copy.goHref(product.compare.lowestOffer.offerId),
    shopCount: product.shopCount,
    shopCountText: tProduct('shopCount', { count: product.shopCount }),
    oil:
      oil === null
        ? null
        : {
            volumeText: oil.volumeMl === null ? null : format.volume(oil.volumeMl),
            perLitreCents: perLitre,
            perLitreText:
              perLitre === null
                ? null
                : {
                    text: tCategory('pricePerLitre', { price: format.euros(perLitre) }),
                    spoken: tCategory('pricePerLitreSpoken', { price: format.euros(perLitre) }),
                  },
            viscosity: oil.viscosity,
            aceaText: oil.acea === null || oil.acea.length === 0 ? null : t('valueAcea', { tokens: oil.acea.join(', ') }),
            oilTypeText: detail?.oilType == null ? null : tProduct(`oilType.${detail.oilType}`),
            approvals: approvals === null ? null : [...approvals],
            approvalsCountText: approvals === null ? null : t('valueApprovalsCount', { count: approvals.length }),
          },
  };
}

/** What comparePage reads of the category. */
export type CompareCategoryFacts = Pick<PublicCategoryPage, 'slug' | 'ancestors' | 'attributeFilter' | 'shops'>;

/**
 * The page facts (D-3 Q5, Q6): null on a group page, so no tick, no tray and no provider; `attributes` on the
 * engine-oil filter set; the shop note when a shop is chosen; the name link as a template keeping the current car.
 * `productHref` is withCar(productPath(slug), car), passed by the page.
 */
export function comparePage(
  category: CompareCategoryFacts,
  productHref: (slug: string) => string,
  filterColumn: boolean,
): ComparePage | null {
  if (category.ancestors.length === 0) return null;
  return {
    categorySlug: category.slug,
    attributes: category.attributeFilter !== null,
    shopFilterOn: category.shops.some((shop) => shop.chosen),
    filterColumn,
    productHref: productHref('{slug}'),
  };
}
