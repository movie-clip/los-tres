// Expected values of the shipped demo data (demo/feeds/*.csv, src/server/seed).
// The hosts use the reserved `.example` TLD and the EANs the GS1 internal-use
// prefix 200, so none of this can collide with a real shop or product.

export const DEMO_SHOP_HOSTS = [
  'tienda-demo-uno.example',
  'tienda-demo-dos.example',
  'tienda-demo-tres.example',
  'tienda-demo-cuatro.example',
] as const;

export const DEMO_FEED_URLS = [
  'demo-feed:tienda-demo-uno.csv',
  'demo-feed:tienda-demo-dos.csv',
  'demo-feed:tienda-demo-tres.csv',
  'demo-feed:tienda-demo-cuatro.csv',
] as const;

export const DEMO_SHOPS = [
  { slug: 'tienda-demo-uno', name: 'Tienda Demo Uno' },
  { slug: 'tienda-demo-dos', name: 'Tienda Demo Dos' },
  { slug: 'tienda-demo-tres', name: 'Tienda Demo Tres' },
  { slug: 'tienda-demo-cuatro', name: 'Tienda Demo Cuatro' },
] as const;

/** Sold by both demo shops: Dos (1149) is cheaper than Uno (1299). */
export const DEMO_SHARED = {
  slug: 'demo-filtro-de-aceite-oc-1234',
  title: 'DEMO Filtro de aceite OC 1234',
  brand: 'MarcaDemo',
  partNumber: 'OC 1234',
  ean: '2000000000015',
  categorySlug: 'filtros-de-aceite',
  offers: [
    { shopName: 'Tienda Demo Dos', priceCents: 1149 },
    { shopName: 'Tienda Demo Uno', priceCents: 1299 },
  ],
} as const;

/**
 * S17.3 (D-34): a demo oil filter whose page carries the similar-products block. Bosch OF-3897 is sold by three shops
 * (9,90, 10,85 and 12,09 euros: a saving of 2,19) and has exactly one similar product, the other Bosch oil filter
 * (OF-3306: four shops, from 6,35 euros). `neighbour` is that row as the block writes it. The figures are typed here on
 * purpose: unit demo-feeds.test.ts proves the shipped files and this list agree.
 */
export const DEMO_SIMILAR = {
  slug: 'demo-filtro-de-aceite-bosch-of-3897-m20x1-5',
  title: 'DEMO Filtro de aceite Bosch OF-3897 M20x1,5',
  brand: 'Bosch',
  partNumber: 'OF-3897',
  categorySlug: 'filtros-de-aceite',
  shopCount: 3,
  savingCents: 219,
  offers: [
    { shopName: 'Tienda Demo Uno', priceCents: 990 },
    { shopName: 'Tienda Demo Dos', priceCents: 1085 },
    { shopName: 'Tienda Demo Tres', priceCents: 1209 },
  ],
  neighbour: {
    slug: 'demo-filtro-de-aceite-bosch-of-3306',
    title: 'DEMO Filtro de aceite Bosch OF-3306',
    lowestPriceCents: 635,
    shopCount: 4,
  },
} as const;

export const DEMO_DRILL = {
  slug: 'demo-taladro-percutor-650-w',
  title: 'DEMO Taladro percutor 650 W',
  offers: [{ shopName: 'Tienda Demo Uno', priceCents: 4990 }],
} as const;

export const DEMO_WRENCHES = {
  slug: 'demo-juego-de-llaves-fijas-12-piezas',
  title: 'DEMO Juego de llaves fijas 12 piezas',
  offers: [{ shopName: 'Tienda Demo Dos', priceCents: 2999 }],
} as const;

/** Sold by Uno alone, no brand cell: the card renders no brand line. */
export const DEMO_NO_BRAND = {
  slug: 'demo-aceite-de-motor-5w-30-1-l',
  title: 'DEMO Aceite de motor 5W-30 1 L',
  priceCents: 650,
  categorySlug: 'aceite-de-motor',
} as const;

/** A 100-character title (UNO-004), to prove the card clamps instead of breaking the layout. */
export const DEMO_LONG_TITLE = {
  title:
    'DEMO Filtro de habitáculo de carbón activo con triple capa para varios modelos de turismo y furgones',
  priceCents: 1590,
} as const;

/** Mapped nowhere: never public, on any page (AC 24). */
export const DEMO_UNMAPPED_CATEGORY = {
  slug: 'demo-cortacesped-electrico-1200-w',
  title: 'DEMO Cortacésped eléctrico 1200 W',
} as const;

/** The feed row has an empty category cell: unmapped, never public (AC 3). */
export const DEMO_UNMAPPED_EMPTY = {
  slug: 'demo-banco-de-trabajo-plegable',
  title: 'DEMO Banco de trabajo plegable',
} as const;

/** The cheapest public product on the root page (page one, first card): one offer. */
export const DEMO_CHEAPEST = {
  slug: 'demo-filtro-de-aceite-purflux-of-2041',
  title: 'DEMO Filtro de aceite Purflux OF-2041',
  priceCents: 390,
  offerCount: 1,
} as const;

/** Sold by all four demo shops; `offers` is the display order, cheapest first. */
export const DEMO_FOUR_OFFERS = {
  slug: 'demo-filtro-de-aire-mahle-af-4163',
  categorySlug: 'filtros-de-aire',
  offers: [
    { shopName: 'Tienda Demo Dos', priceCents: 1195 },
    { shopName: 'Tienda Demo Tres', priceCents: 1295 },
    { shopName: 'Tienda Demo Cuatro', priceCents: 1395 },
    { shopName: 'Tienda Demo Uno', priceCents: 1530 },
  ],
} as const;

/** One public product per populated leaf, to prove each category's own illustration. */
export const DEMO_ILLUSTRATED = {
  'aceite-de-motor': 'demo-aceite-mobil-5w-30-sintetico-4-l',
  'filtros-de-aceite': 'demo-filtro-de-aceite-bosch-of-3306',
  'filtros-de-aire': 'demo-filtro-de-aire-mahle-af-4163',
  'filtros-de-habitaculo': 'demo-filtro-de-habitaculo-mahle-ca-1118-antipolen',
} as const;

/**
 * S5.9 (#280, D-2, AC 29): the demo Bosch oil filter fits 12 distinct vehicles of 6 makes after one import,
 * in vehicle-list (position) order: UNO-216 gives 11 of them and DOS-212 the Clio IV 1.5 dCi. Sandero III
 * straddles the tenth row (TCe is the 10th, Eco-G the 11th). The slugs are typed here on purpose: this is
 * the shipped feed's expectation, and unit demo-feeds.test.ts proves the files and this list agree.
 */
export const DEMO_BOSCH = {
  slug: 'demo-filtro-de-aceite-bosch-of-3306',
  partNumber: 'OF-3306',
  vehicles: [
    'seat-leon-iii-2012-2020-1-6-tdi-115cv',
    'seat-leon-iii-2012-2020-1-4-tsi-125cv',
    'volkswagen-golf-vii-2012-2020-1-6-tdi-110cv',
    'volkswagen-golf-vii-2012-2020-1-4-tsi-125cv',
    'volkswagen-polo-vi-2017-1-0-tsi-95cv',
    'renault-clio-iv-2012-2019-0-9-tce-90cv',
    'renault-clio-iv-2012-2019-1-5-dci-90cv',
    'renault-megane-iv-2015-1-5-dci-110cv',
    'peugeot-308-ii-2013-2021-1-6-bluehdi-120cv',
    'dacia-sandero-iii-2020-1-0-tce-90cv',
    'dacia-sandero-iii-2020-1-0-tce-eco-g-100cv',
    'ford-puma-i-2019-1-0-ecoboost-hybrid-125cv',
  ],
  makes: 6,
  /** The six demo cars it fits (true) or does not (false): the same as before the extension (AC 29). */
  demoCars: {
    'seat-leon-iii-2012-2020-1-6-tdi-115cv': true,
    'volkswagen-golf-vii-2012-2020-1-6-tdi-110cv': true,
    'renault-clio-iv-2012-2019-1-5-dci-90cv': true,
    'toyota-corolla-e210-2019-1-8-hybrid-122cv': false,
    'peugeot-208-ii-2019-1-2-puretech-100cv': false,
    'seat-ibiza-v-2017-1-0-tsi-95cv': false,
  },
} as const;

/**
 * S19.8 (D-3, AC 26): the home's oil-change block over the demo. The one fuel-filter row (UNO-236) fits the León
 * III 1.6 TDI and the Golf VII 1.6 TDI, so those two cars have all five parts; the Corolla and the 208 lack only the
 * fuel filter; the Passat has no fitment at all. León's five picks were worked out by hand from the files:
 * 25,95 + 5,49 + 6,90 + 16,80 + 7,45 = 62,59 euros, from four shops. Typed here on purpose: the unit
 * demo-feeds.test.ts proves the files agree, and the integration demo-categories.test.ts that the reader does.
 */
export const DEMO_OIL_CHANGE = {
  complete: ['seat-leon-iii-2012-2020-1-6-tdi-115cv', 'volkswagen-golf-vii-2012-2020-1-6-tdi-110cv'],
  missingFuel: ['toyota-corolla-e210-2019-1-8-hybrid-122cv', 'peugeot-208-ii-2019-1-2-puretech-100cv'],
  none: 'volkswagen-passat-b8-2014-2-0-tdi-150cv',
  leon: { sumCents: 6259, shopCount: 4 },
  fuelRow: { externalId: 'UNO-236', ean: '2000000100487', priceCents: 1680 },
} as const;

/** Public products per category subtree after one import (AC 9, 23). Keys are the fixed tree slugs. */
export const DEMO_CATEGORY_COUNTS = {
  'mantenimiento-del-coche': 51,
  'aceite-de-motor': 16,
  'filtros-de-aceite': 12,
  'filtros-de-aire': 12,
  'filtros-de-combustible': 1,
  'filtros-de-habitaculo': 10,
} as const;

/** After one import: 55 products and 125 offers, of which 51 products are public. */
export const DEMO_COUNTS = {
  products: 55,
  offers: 125,
  publicProducts: 51,
  feeds: 4,
  shops: 4,
  categoryMappings: 17,
} as const;

/** Rows per demo feed file and the products a first import creates from each, in seed order. */
export const DEMO_FEED_ROWS = {
  uno: { rows: 40, productsCreated: 40 },
  dos: { rows: 35, productsCreated: 5 },
  tres: { rows: 28, productsCreated: 8 },
  cuatro: { rows: 22, productsCreated: 2 },
} as const;

/** Display names of the fixed categories, by slug (a unit test keeps this equal to FIXED_CATEGORY_TREE). */
export const DEMO_CATEGORY_NAMES = {
  'mantenimiento-del-coche': 'Mantenimiento del coche',
  'aceite-de-motor': 'Aceite de motor',
  'filtros-de-aceite': 'Filtros de aceite',
  'filtros-de-aire': 'Filtros de aire',
  'filtros-de-combustible': 'Filtros de combustible',
  'filtros-de-habitaculo': 'Filtros de habitáculo',
} as const;

/** The engine-oil brand J14 chooses after 5W-30: one of its products holds 5W-30 (CAS-5W30-4, tienda-demo-uno and tienda-demo-cuatro). */
export const DEMO_OIL_BRAND = { name: 'Castrol', slug: 'castrol' } as const;

/**
 * S17.7, J14: the lowest and the highest of the 16 demo oils' lowest prices (DEMO Aceite de motor 5W-30 1 L at 6,50
 * euros, Motul 15W-40 5 L at 54,90), and a range that lists two of them (Liqui Moly 0W-30 1 L at 10,90 and Repsol
 * 10W-40 2 L at 15,95; the next ones are 7,95 and 22,90). Counted by hand from demo/feeds.
 */
export const DEMO_OIL_PRICE_BOUNDS = { minCents: 650, maxCents: 5490 } as const;
export const DEMO_OIL_PRICE_RANGE = { from: '10', to: '20', count: 2 } as const;
