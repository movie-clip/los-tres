import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FIXED_CATEGORY_TREE } from '@/db/category-tree';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { ATTRIBUTES } from '@/server/category-attributes';
import { readsAnyAttribute } from '@/server/importer/attribute-fill';
import { parseEan } from '@/server/matching';
import { parseCsv } from '@/server/importer/csv';
import { readHeader, validateRow, type ValidRow } from '@/server/importer/validate';
import { demoCategoryMappings, demoShops } from '@/server/seed/demo-data';
import { slugify } from '@/server/slug';

import { DEMO_BOSCH, DEMO_CATEGORY_COUNTS, DEMO_COUNTS, DEMO_FEED_ROWS, DEMO_OIL_CHANGE, DEMO_SIMILAR } from '../fixtures/demo';

// The shipped demo feeds (demo/feeds/*.csv) are data, not code: this reads them
// with the importer's own header and row validators and pins the invariants the
// fixtures in tests/fixtures/demo.ts and the e2e rely on. No database, no network.

const FEED_DIR = path.resolve(import.meta.dirname, '../../demo/feeds');
const HEADER =
  'id,title,brand,part_number,ean,price,currency,url,description,category,fitment,viscosity,volume_l,acea,oil_type,approvals';
const PAGE_SIZE = 24;

type DemoRow = ValidRow & { feedFile: string; leaf: string | null };

function loadFeed(feedFile: string): { rows: DemoRow[]; rejects: unknown[]; header: string } {
  const text = readFileSync(path.join(FEED_DIR, feedFile), 'utf8');
  const [header, ...records] = parseCsv(text).filter((cells) => cells.some((cell) => cell.trim() !== ''));
  const columns = readHeader(header);
  if (columns === null) throw new Error(`${feedFile}: header misses a required column`);
  const rows: DemoRow[] = [];
  const rejects: unknown[] = [];
  records.forEach((cells, index) => {
    const result = validateRow(cells, columns, index + 2);
    if (!result.ok) {
      rejects.push(result.reject);
      return;
    }
    const mapping = demoCategoryMappings.find(
      (m) => m.feedFile === feedFile && m.feedCategory === result.row.feedCategory,
    );
    rows.push({ ...result.row, feedFile, leaf: mapping?.categorySlug ?? null });
  });
  return { rows, rejects, header: header.join(',') };
}

const feeds = demoShops.map((shop) => ({ shop, ...loadFeed(shop.feedFile) }));
const allRows = feeds.flatMap((feed) => feed.rows);

/** A product as the importer sees it: rows sharing an EAN are one product, a row without EAN is its own. */
function productKey(row: DemoRow): string {
  return row.eanNormalised ?? `${row.feedFile}:${row.externalId}`;
}

function groupProducts(): Map<string, DemoRow[]> {
  const groups = new Map<string, DemoRow[]>();
  for (const row of allRows) groups.set(productKey(row), [...(groups.get(productKey(row)) ?? []), row]);
  return groups;
}

describe('shipped demo feeds (demo/feeds/*.csv)', () => {
  it.each(feeds.map((feed) => [feed.shop.feedFile, feed] as const))(
    '%s has the canonical header and no rejected row',
    (_file, feed) => {
      expect(feed.header).toBe(HEADER);
      expect(feed.rejects).toEqual([]);
    },
  );

  it('has one feed file per demo shop, with the row counts the fixtures expect', () => {
    expect(feeds.map((feed) => feed.rows.length)).toEqual([
      DEMO_FEED_ROWS.uno.rows,
      DEMO_FEED_ROWS.dos.rows,
      DEMO_FEED_ROWS.tres.rows,
      DEMO_FEED_ROWS.cuatro.rows,
    ]);
    expect(allRows).toHaveLength(DEMO_COUNTS.offers);
    expect(new Set(feeds.map((feed) => feed.shop.feedFile)).size).toBe(DEMO_COUNTS.feeds);
  });

  it('uses each external id once per feed and never a retired filler id', () => {
    for (const feed of feeds) {
      const ids = feed.rows.map((row) => row.externalId);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(allRows.some((row) => /^UNO-1\d\d$/.test(row.externalId))).toBe(false);
  });

  it('starts every title with DEMO, so every slug starts demo-', () => {
    for (const row of allRows) expect(row.title.startsWith('DEMO ')).toBe(true);
  });

  it('gives every EAN a valid check digit, in the reserved 200 internal-use prefix', () => {
    for (const row of allRows.filter((r) => r.ean !== null)) {
      expect(parseEan(row.ean ?? '').kind).toBe('valid');
      expect(row.eanNormalised).toMatch(/^200\d{10}$/);
    }
  });

  it('keeps every shop link on its own reserved .example host', () => {
    for (const feed of feeds) {
      for (const row of feed.rows) {
        expect(new URL(row.url).hostname).toBe(`${feed.shop.slug}.example`);
      }
    }
  });

  it('writes every price as a decimal string with exactly two decimals (no float, no whole euro)', () => {
    for (const feed of feeds) {
      const text = readFileSync(path.join(FEED_DIR, feed.shop.feedFile), 'utf8');
      const [header, ...records] = parseCsv(text).filter((cells) => cells.some((cell) => cell.trim() !== ''));
      const priceAt = header.indexOf('price');
      for (const cells of records) expect(cells[priceAt].trim()).toMatch(/^\d+\.\d\d$/);
    }
  });

  it('shares brand, title and category leaf across every row of one EAN, except the grandfathered OC 1234 pair', () => {
    for (const [key, rows] of groupProducts()) {
      if (rows.length < 2) continue;
      const leaves = new Set(rows.map((row) => row.leaf));
      expect(leaves.size, `leaf of ${key}`).toBe(1);
      expect(new Set(rows.map((row) => row.brand)).size, `brand of ${key}`).toBe(1);
      if (rows.some((row) => row.externalId === 'DOS-100')) continue;
      expect(new Set(rows.map((row) => row.title)).size, `title of ${key}`).toBe(1);
    }
  });

  it('never prices one product twice at the same amount', () => {
    for (const [key, rows] of groupProducts()) {
      const prices = rows.map((row) => row.priceCents);
      expect(new Set(prices).size, `prices of ${key}`).toBe(prices.length);
    }
  });

  it('gives each product a unique title', () => {
    const titles = [...groupProducts().values()].map((rows) => rows[0].title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('maps exactly one feed category and one row to filtros-de-combustible: the S19.8 fuel row (D-3)', () => {
    expect(demoCategoryMappings.filter((m) => (m.categorySlug as string) === 'filtros-de-combustible')).toEqual([
      { feedFile: 'tienda-demo-uno.csv', feedCategory: 'Recambios > Filtros de combustible', categorySlug: 'filtros-de-combustible' },
    ]);
    const fuel = allRows.filter((row) => (row.leaf as string | null) === 'filtros-de-combustible');
    expect(fuel.map((row) => [row.externalId, row.eanNormalised, row.priceCents])).toEqual([
      [DEMO_OIL_CHANGE.fuelRow.externalId, DEMO_OIL_CHANGE.fuelRow.ean, DEMO_OIL_CHANGE.fuelRow.priceCents],
    ]);
    expect([...fuel[0].fitment].sort()).toEqual([...DEMO_OIL_CHANGE.complete].sort());
    expect(DEMO_CATEGORY_COUNTS['filtros-de-combustible']).toBe(1);
  });

  it('has a mapping for every demo feed category it declares, except the deliberately unmapped products', () => {
    const unmapped = allRows.filter((row) => row.leaf === null);
    expect(unmapped.map((row) => row.externalId).sort()).toEqual(['DOS-101', 'DOS-102', 'DOS-103', 'UNO-002']);
  });

  it('keeps the catalogue to the fixture counts: products, public products, per leaf', () => {
    const groups = groupProducts();
    const mapped = [...groups.values()].filter((rows) => rows[0].leaf !== null);
    expect(groups.size).toBe(DEMO_COUNTS.products);
    expect(mapped).toHaveLength(DEMO_COUNTS.publicProducts);
    const perLeaf = new Map<string, number>();
    for (const rows of mapped) perLeaf.set(rows[0].leaf ?? '', (perLeaf.get(rows[0].leaf ?? '') ?? 0) + 1);
    for (const [leaf, count] of perLeaf) {
      expect(count, leaf).toBe(DEMO_CATEGORY_COUNTS[leaf as keyof typeof DEMO_CATEGORY_COUNTS]);
      expect(count, `${leaf} stays on one page`).toBeLessThanOrEqual(PAGE_SIZE);
    }
  });
});

// S5.6, AC 29 to 33: the fitment of the demo feeds, computed from the files.
describe('fitment in the shipped demo feeds (S5.6)', () => {
  const known = new Set(VEHICLE_CATALOGUE.map((vehicle) => vehicle.slug));
  const publicGroups = [...groupProducts().values()].filter((rows) => rows[0].leaf !== null);

  /** The union of the lists of every row of a product, as the importer builds it (D-6). */
  const listOf = (rows: DemoRow[]): Set<string> => new Set(rows.flatMap((row) => [...row.fitment]));

  /** The fit state of a product for one vehicle, from the lists alone. */
  const stateOf = (rows: DemoRow[], slug: string): 'fits' | 'no-fit' | 'unknown' => {
    const list = listOf(rows);
    if (list.size === 0) return 'unknown';
    return list.has(slug) ? 'fits' : 'no-fit';
  };

  it('puts fitment in the header of every demo file, followed only by the five attribute columns (S15.3)', () => {
    for (const feed of feeds) {
      const header = feed.header.split(',');
      expect(header.slice(header.indexOf('fitment'))).toEqual([
        'fitment',
        ...ATTRIBUTES.map((attribute) => attribute.column),
      ]);
    }
  });

  it('names only slugs of the vehicle list, so the first import prints 0 unknown slugs (AC 29)', () => {
    const used = new Set(allRows.flatMap((row) => [...row.fitment]));
    expect(used.size).toBeGreaterThan(0);
    for (const slug of used) expect(known.has(slug), slug).toBe(true);
  });

  it('writes every list as clean slugs: lowercase, no spaces, no repeat, no empty item', () => {
    for (const feed of feeds) {
      const text = readFileSync(path.join(FEED_DIR, feed.shop.feedFile), 'utf8');
      const [header, ...records] = parseCsv(text).filter((cells) => cells.some((cell) => cell.trim() !== ''));
      const at = header.indexOf('fitment');
      for (const cells of records) {
        const cell = cells[at];
        if (cell === '') continue;
        const items = cell.split('|');
        expect(items.every((item) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(item)), cell).toBe(true);
        expect(new Set(items).size, cell).toBe(items.length);
      }
    }
  });

  it('gives most public filters a fitment, at least two oils, and leaves some public products without (AC 30)', () => {
    const inLeaf = (leaf: string) => publicGroups.filter((rows) => rows[0].leaf === leaf);
    for (const leaf of ['filtros-de-aceite', 'filtros-de-aire', 'filtros-de-habitaculo']) {
      const group = inLeaf(leaf);
      const withList = group.filter((rows) => listOf(rows).size > 0);
      expect(withList.length * 2, `${leaf} mostly carries fitment`).toBeGreaterThan(group.length);
    }
    expect(inLeaf('aceite-de-motor').filter((rows) => listOf(rows).size > 0).length).toBeGreaterThanOrEqual(2);
    expect(publicGroups.some((rows) => listOf(rows).size === 0)).toBe(true);
  });

  it('shows all three fit states for at least one vehicle of the list among public products (AC 31)', () => {
    const states = (slug: string) => new Set(publicGroups.map((rows) => stateOf(rows, slug)));
    const complete = VEHICLE_CATALOGUE.filter((vehicle) => states(vehicle.slug).size === 3);
    expect(complete.length).toBeGreaterThan(0);
    // The screen vehicle of the later fitment stories is one of them.
    expect(states('seat-leon-iii-2012-2020-1-6-tdi-115cv').size).toBe(3);
  });

  // S5.9 #280, D-2 and AC 29: the demo product that makes the vehicle list collapse.
  it('gives the Bosch oil filter 12 distinct vehicles of 6 makes, in vehicle-list order, over the 10 boundary (AC 29)', () => {
    const bosch = [...groupProducts().values()].find((rows) => rows[0].partNumber === DEMO_BOSCH.partNumber);
    if (bosch === undefined) throw new Error('no Bosch OF-3306 in the demo feeds');
    const list = listOf(bosch);
    expect(list.size).toBeGreaterThanOrEqual(11);
    const makes = new Set([...list].map((slug) => VEHICLE_CATALOGUE.find((vehicle) => vehicle.slug === slug)?.makeSlug));
    expect(makes.size).toBeGreaterThanOrEqual(3);
    // The pinned list is the files' list, in the catalogue's position order.
    const inOrder = VEHICLE_CATALOGUE.filter((vehicle) => list.has(vehicle.slug)).map((vehicle) => vehicle.slug);
    expect(inOrder).toEqual([...DEMO_BOSCH.vehicles]);
    expect(list.size).toBe(DEMO_BOSCH.vehicles.length);
    expect(makes.size).toBe(DEMO_BOSCH.makes);
  });

  it('keeps the six demo cars fit states of the Bosch filter, and gives no other product the extra vehicles (AC 29)', () => {
    const bosch = [...groupProducts().values()].find((rows) => rows[0].partNumber === DEMO_BOSCH.partNumber)!;
    for (const [slug, fits] of Object.entries(DEMO_BOSCH.demoCars)) {
      expect(stateOf(bosch, slug), slug).toBe(fits ? 'fits' : 'no-fit');
    }
    const extras = DEMO_BOSCH.vehicles.filter((slug) => !(slug in DEMO_BOSCH.demoCars));
    expect(extras.length).toBeGreaterThanOrEqual(8);
    const others = [...groupProducts().values()].filter((rows) => rows[0].partNumber !== DEMO_BOSCH.partNumber);
    for (const rows of others) for (const slug of extras) expect(listOf(rows).has(slug), `${rows[0].partNumber} ${slug}`).toBe(false);
  });

  // S19.8 (AC 26, D-3): which of the five oil-change parts each pinned demo car has a fitting public product in.
  it('gives the oil-change demo cars the pinned parts: two complete, two without fuel, the Passat none', () => {
    const leaves = FIXED_CATEGORY_TREE.children.map((child) => child.slug);
    const partsOf = (slug: string) =>
      leaves.filter((leaf) => publicGroups.some((rows) => rows[0].leaf === leaf && stateOf(rows, slug) === 'fits'));
    for (const slug of DEMO_OIL_CHANGE.complete) expect(partsOf(slug), slug).toEqual(leaves);
    for (const slug of DEMO_OIL_CHANGE.missingFuel) {
      expect(partsOf(slug), slug).toEqual(leaves.filter((leaf) => leaf !== 'filtros-de-combustible'));
    }
    expect(partsOf(DEMO_OIL_CHANGE.none)).toEqual([]);
  });

  it('has a product two feeds sell, with a list from each feed that share a vehicle (AC 32)', () => {
    const shared = publicGroups.filter((rows) => {
      const given = rows.filter((row) => row.fitment.length > 0);
      if (new Set(given.map((row) => row.feedFile)).size < 2) return false;
      const counts = new Map<string, number>();
      for (const file of new Set(given.map((row) => row.feedFile))) {
        const ofFile = new Set(given.filter((row) => row.feedFile === file).flatMap((row) => [...row.fitment]));
        for (const slug of ofFile) counts.set(slug, (counts.get(slug) ?? 0) + 1);
      }
      return [...counts.values()].some((n) => n >= 2);
    });
    expect(shared.length).toBeGreaterThan(0);
  });

  it('gives no fitment to a row that is not a car part: the unmapped rows (AC 33)', () => {
    const unmapped = allRows.filter((row) => row.leaf === null);
    expect(unmapped.length).toBeGreaterThan(0);
    for (const row of unmapped) expect(row.fitment, row.externalId).toEqual([]);
  });
});

describe('the demo attributes (S15.3, AC 42, 43)', () => {
  const ENGINE_OIL = 'aceite-de-motor';
  const withAttributes = allRows.filter((row) => readsAnyAttribute(row.attributes));

  it('gives every demo row an entry that reads: no demo row has an unparsed value, so the second import prints no attribute line (AC 43)', () => {
    expect(allRows.flatMap((row) => row.unparsed.map((key) => `${row.externalId}:${key}`))).toEqual([]);
  });

  it('carries values on exactly the four engine-oil rows of tienda-demo-cuatro (AC 42 as narrowed, D-30) and on no other row: a filter, a drill and a wrench row leave all five cells empty', () => {
    expect(withAttributes.map((row) => row.externalId)).toEqual(['CUATRO-201', 'CUATRO-202', 'CUATRO-203', 'CUATRO-204']);
    for (const row of withAttributes) expect(row.leaf, row.externalId).toBe(ENGINE_OIL);
    for (const row of allRows.filter((candidate) => candidate.leaf !== ENGINE_OIL)) {
      expect(row.attributes, row.externalId).toEqual({ viscosity: null, volumeMl: null, acea: null, oilType: null, approvals: null });
    }
  });

  it('holds, for the four rows of tienda-demo-cuatro that carry an entry, the stored forms the shop wrote in other spellings', () => {
    const byId = new Map(allRows.map((row) => [row.externalId, row.attributes]));
    expect(byId.get('CUATRO-201')).toEqual({
      viscosity: '5W-30',
      volumeMl: 4000,
      acea: ['C3'],
      oilType: 'synthetic',
      approvals: ['Homologación demo 501', 'Homologación demo 502'],
    });
    expect(byId.get('CUATRO-202')).toEqual({ viscosity: '5W-30', volumeMl: 4000, acea: ['C3'], oilType: 'synthetic', approvals: null });
    expect(byId.get('CUATRO-203')).toEqual({
      viscosity: '5W-30',
      volumeMl: 4500,
      acea: ['C3'],
      oilType: 'synthetic',
      approvals: ['Homologación demo 503'],
    });
    expect(byId.get('CUATRO-204')).toEqual({
      viscosity: '10W-40',
      volumeMl: 5000,
      acea: ['A3/B4'],
      oilType: 'mineral',
      approvals: [
        'Homologación demo 504',
        'Homologación demo 505',
        'Homologación demo 506',
        'Homologación demo 507',
        'Homologación demo 508',
        'Homologación demo 509',
        'Homologación demo 510',
        'Homologación demo 511',
        'Homologación demo 512',
        'Homologación demo 513',
      ],
    });
  });

  it('writes the entry in the cells, not in the description: the four rows would hold nothing if the entry cells were blank (AC 42: not mined)', () => {
    for (const id of ['CUATRO-201', 'CUATRO-202', 'CUATRO-203', 'CUATRO-204']) {
      const row = allRows.find((candidate) => candidate.externalId === id);
      expect(row, id).toBeDefined();
      // The description names the grade and the norm, as a shop's text does; the import never reads it.
      expect(row?.description ?? '', id).toMatch(/\d+W-\d+/);
    }
  });

  it('keeps the invented approvals invented: every item says demo', () => {
    for (const row of allRows) for (const item of row.attributes.approvals ?? []) expect(item).toMatch(/demo/i);
  });
});

// S17.3 (D-34): the demo product the product page's browser test uses for the line and the similar block.
describe('the demo product with a similar-products block (S17.3, D-34)', () => {
  const groups = [...groupProducts().values()];
  const byPart = (part: string) => groups.find((rows) => rows[0].partNumber === part);

  it('is sold by three shops at the pinned prices, one price each, so the saving is the dearest minus the cheapest', () => {
    const rows = byPart(DEMO_SIMILAR.partNumber);
    if (rows === undefined) throw new Error('no OF-3897 in the demo feeds');
    expect(new Set(rows.map((row) => row.feedFile)).size).toBe(DEMO_SIMILAR.shopCount);
    expect(rows).toHaveLength(DEMO_SIMILAR.shopCount);
    const prices = rows.map((row) => row.priceCents).sort((a, b) => a - b);
    expect(prices).toEqual(DEMO_SIMILAR.offers.map((offer) => offer.priceCents));
    expect(prices[prices.length - 1] - prices[0]).toBe(DEMO_SIMILAR.savingCents);
    expect(rows.every((row) => row.leaf === DEMO_SIMILAR.categorySlug)).toBe(true);
    expect(slugify(rows[0].title)).toBe(DEMO_SIMILAR.slug);
    expect(rows[0].title).toBe(DEMO_SIMILAR.title);
  });

  it('has exactly one similar product, the other Bosch oil filter, and no other filter of the brand in the category', () => {
    const sameBrand = groups.filter(
      (rows) => rows[0].leaf === DEMO_SIMILAR.categorySlug && rows[0].brand?.trim().toUpperCase() === DEMO_SIMILAR.brand.toUpperCase(),
    );
    expect(sameBrand.map((rows) => rows[0].partNumber).sort()).toEqual([DEMO_BOSCH.partNumber, DEMO_SIMILAR.partNumber].sort());
    const neighbour = sameBrand.find((rows) => rows[0].partNumber === DEMO_BOSCH.partNumber) ?? [];
    expect(slugify(neighbour[0].title)).toBe(DEMO_SIMILAR.neighbour.slug);
    expect(neighbour[0].title).toBe(DEMO_SIMILAR.neighbour.title);
    expect(new Set(neighbour.map((row) => row.feedFile)).size).toBe(DEMO_SIMILAR.neighbour.shopCount);
    expect(Math.min(...neighbour.map((row) => row.priceCents))).toBe(DEMO_SIMILAR.neighbour.lowestPriceCents);
  });

  it('leaves the shared-EAN product without a block: no other product of its brand in its category, so its page shows none', () => {
    const shared = byPart('OC 1234');
    if (shared === undefined) throw new Error('no OC 1234 in the demo feeds');
    const brand = shared[0].brand?.trim().toUpperCase() ?? '';
    const others = groups.filter((rows) => rows !== shared && rows[0].leaf === shared[0].leaf && rows[0].brand?.trim().toUpperCase() === brand);
    expect(others).toEqual([]);
  });
});
