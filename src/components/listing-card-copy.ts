import { countArgs } from '@/i18n/count';
import type { CategoryProductCard } from '@/server/catalogue/category-page';
import type { CardShopsView, ShopLineData } from '@/server/catalogue/shop-lines';

import { toIllustrationKey } from './CategoryIllustration';
import { fitMarkKind } from './FitMark';
import { CARD_LINES_SHOWN, type ListingCardProps, type ListingCardTag } from './ListingCard';
import { oilRowTags, perLitreCopy, type OilRowFormat, type OilRowTranslator } from './oil-row-copy';
import type { ShopLineProps } from './ShopLine';

type Values = Record<string, string | number>;

/** The Category messages the card reads, as `getTranslations('Category')` gives them. */
export type ListingCardCategoryTranslator = (
  key:
    | Parameters<OilRowTranslator>[0]
    | 'specRef'
    | 'shopLinkBest'
    | 'shopLinkBestName'
    | 'shopLinkOther'
    | 'shopLinkOtherName'
    | 'cardSaving'
    | 'cardMore'
    | 'cardMoreName'
    | 'cardLess'
    | 'cardLessName'
    | 'tagBestPerLitre'
    | 'tagBestPerLitreSpoken',
  values?: Values,
) => string;

/** The Product messages the card reuses unchanged (AC 45). */
export type ListingCardProductTranslator = (
  key: 'shopCount' | 'cheapestTag' | 'difference' | 'differenceSpoken' | 'samePrice',
  values?: Values,
) => string;

/** The Fit messages of the compatibility tag. */
export type ListingCardFitTranslator = (key: 'markFits' | 'markNoFit', values?: Values) => string;

/**
 * What the page passes in: the narrowed translators, the one euro and volume writers, the /go path and the product
 * path (with the car). The page imports the src/server functions; this file, like every component, imports
 * types only from there (05-design § Import boundary).
 */
export type ListingCardCopy = {
  t: ListingCardCategoryTranslator;
  tProduct: ListingCardProductTranslator;
  tFit: ListingCardFitTranslator;
  format: OilRowFormat;
  /** goPath: never carries the car. */
  goHref: (offerId: number) => string;
  /** withCar(productPath(slug), car). */
  productHref: (slug: string) => string;
};

/** The heading level is the page's: 3 inside a listing group, 2 otherwise. */
export type ListingCardContent = Omit<ListingCardProps, 'headingLevel'>;

function lineProps(line: ShopLineData, copy: ListingCardCopy): ShopLineProps {
  const { t, tProduct, format } = copy;
  // The main label on a best line and on every line at the lowest price; the outline one elsewhere (AC 19 to 21).
  const main = line.emphasis !== 'regular';
  const shopName = line.shopName;
  const difference = line.differenceCents === null ? null : format.euros(line.differenceCents);
  return {
    size: 'compact',
    emphasis: line.emphasis,
    shopName,
    initials: line.initials,
    price: format.euros(line.priceCents),
    priceCents: line.priceCents,
    difference:
      difference === null
        ? null
        : {
            text: tProduct('difference', { amount: difference }),
            spoken: tProduct('differenceSpoken', { amount: difference }),
          },
    tagLabel: tProduct('cheapestTag'),
    link: {
      href: copy.goHref(line.offerId),
      accessibleName: main ? t('shopLinkBestName', { shopName }) : t('shopLinkOtherName', { shopName }),
      label: main ? t('shopLinkBest') : t('shopLinkOther'),
    },
  };
}

function tagsOf(product: CategoryProductCard, copy: ListingCardCopy): ListingCardContent['tags'] {
  const { t, tFit, format } = copy;
  const items: ListingCardTag[] = [];
  if (product.oil?.isBestPerLitre === true) {
    items.push({ key: 'best-per-litre', text: t('tagBestPerLitre'), spoken: t('tagBestPerLitreSpoken') });
  }
  const kind = fitMarkKind(product.fitGroup);
  if (kind !== null) {
    items.push({ key: 'fit', kind, label: kind === 'fits' ? tFit('markFits') : tFit('markNoFit') });
  }
  items.push(...(oilRowTags(t, product.oil, format)?.items ?? []));
  const perLitre = perLitreCopy(t, product.oil?.pricePerLitreCents ?? null, format);
  if (perLitre !== null) items.push({ key: 'per-litre', ...perLitre });
  return items.length === 0 ? null : { label: t('tagsLabel'), items };
}

/**
 * The one mapping of a reader card to the listing card (S19.6), for the category page (leaf and group) and the
 * search page. The emphasis, the differences and the spread come from the shops view; this file never compares
 * prices and reads no saving figure of its own.
 */
export function listingCardProps(
  product: CategoryProductCard,
  shops: CardShopsView,
  copy: ListingCardCopy,
): ListingCardContent {
  const { t, tProduct, format } = copy;
  const title = product.title;
  const left = shops.lines.length - CARD_LINES_SHOWN;
  const spread = shops.spread;
  return {
    href: copy.productHref(product.slug),
    title,
    brand: product.brand,
    spec: product.partNumber === null ? null : t('specRef', { partNumber: product.partNumber }),
    illustration: toIllustrationKey(product.categorySlug),
    tags: tagsOf(product, copy),
    shops: {
      count: tProduct('shopCount', { count: product.shopCount }),
      lines: shops.lines.map((line) => lineProps(line, copy)),
      more:
        left > 0
          ? {
              closed: { text: t('cardMore', countArgs(left)), spoken: t('cardMoreName', { ...countArgs(left), title }) },
              open: { text: t('cardLess'), spoken: t('cardLessName', { title }) },
            }
          : null,
      foot:
        spread.kind === 'amount'
          ? { kind: 'saving', text: t('cardSaving', { amount: format.euros(spread.cents) }) }
          : spread.kind === 'same'
            ? { kind: 'same', text: tProduct('samePrice') }
            : null,
    },
  };
}
