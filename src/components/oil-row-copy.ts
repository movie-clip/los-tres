import type { OilRow } from '@/server/catalogue/category-page';

import type { ProductCardProps, ProductCardTag } from './ProductCard';

/** The Category messages the engine-oil row and the product page read, as `getTranslations('Category')` gives them. */
export type OilRowTranslator = (
  key:
    | 'tagsLabel'
    | 'tagAcea'
    | 'tagAceaMore'
    | 'tagAceaMoreSpoken'
    | 'pricePerLitre'
    | 'pricePerLitreSpoken',
  values?: Record<string, string | number>,
) => string;

/**
 * The two formatters the strings are made with, passed in by the page: `euros` is
 * `formatEuroCents` and `volume` is `formatVolumeMl`, the one writer of each. The
 * page imports them; this helper, like every file under src/components, imports no
 * runtime value from src/server.
 */
export type OilRowFormat = {
  euros: (cents: number) => string;
  volume: (ml: number) => string;
};

/** ACEA tokens written in the tag; the rest are counted in "+N" (AC 3). */
const ACEA_TOKENS_SHOWN = 3;

/**
 * The tag line of an engine-oil row (S17.2, AC 1 to 3): viscosity, volume and
 * ACEA, each only when held, in that order. Null for a row whose category lacks the
 * engine-oil filter set (`oil` null) and for an oil holding none of the three, so the row is today's (AC 5, 6).
 */
export function oilRowTags(
  t: OilRowTranslator,
  oil: OilRow | null,
  format: OilRowFormat,
): ProductCardProps['tags'] {
  if (oil === null) return null;
  const items: ProductCardTag[] = [];
  if (oil.viscosity !== null) items.push({ key: 'viscosity', text: oil.viscosity, more: null });
  if (oil.volumeMl !== null) items.push({ key: 'volume', text: format.volume(oil.volumeMl), more: null });
  if (oil.acea !== null && oil.acea.length > 0) {
    const beyond = oil.acea.length - ACEA_TOKENS_SHOWN;
    items.push({
      key: 'acea',
      text: t('tagAcea', { tokens: oil.acea.slice(0, ACEA_TOKENS_SHOWN).join(', ') }),
      more:
        beyond > 0
          ? { text: t('tagAceaMore', { count: beyond }), spoken: t('tagAceaMoreSpoken', { count: beyond }) }
          : null,
    });
  }
  return items.length === 0 ? null : { label: t('tagsLabel'), items };
}

/**
 * The per-litre figure, "7,37 €/L", and its spoken twin, "7,37 € por litro"
 * (AC 14). Null when no figure exists (no stored volume, or not an engine oil):
 * the caller draws no line and nothing in its place (AC 15, 20).
 */
export function perLitreCopy(
  t: OilRowTranslator,
  cents: number | null,
  format: OilRowFormat,
): { text: string; spoken: string } | null {
  if (cents === null) return null;
  const price = format.euros(cents);
  return { text: t('pricePerLitre', { price }), spoken: t('pricePerLitreSpoken', { price }) };
}
