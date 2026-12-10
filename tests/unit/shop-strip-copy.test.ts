import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';

import messages from '../../messages/es-ES.json';
import {
  shopBarView,
  shopStripView,
  toggledShops,
  type ShopStripTranslator,
} from '../../src/components/shop-strip-copy';
import { categoryListingPath } from '../../src/server/catalogue/paths';
import type { CategoryShop } from '../../src/server/catalogue/shop-strip';

// S19.12 TT-15 (AC 5, 12 to 19, 22, 25, 46; 03-ux § 3, § 6, 05-design D10, D11): the strip and the bar as views.
// The translator is the real es-ES message file, so the strings below are the story's § Copy as the page shows
// them; the links go through the real listing builder, so the toggled set is read from the href it writes.

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' }) as unknown as ShopStripTranslator;
const OIL = 'aceite-de-motor';

const shop = (slug: string, name: string, productCount: number, cheapestCount = 0, chosen = false): CategoryShop => ({
  slug,
  name,
  productCount,
  cheapestCount,
  cheapestTag: cheapestCount === 0 ? null : 'other',
  chosen,
});
const top = (entry: CategoryShop): CategoryShop => ({ ...entry, cheapestTag: 'top' });

const AUTODOC = top(shop('autodoc', 'Autodoc', 7, 6));
const AMAZON = shop('amazon', 'Amazon', 6, 1);
const OSCARO = shop('oscaro', 'Oscaro', 5, 1);
const NORAUTO = shop('norauto', 'Norauto', 3);
const SIX = [AUTODOC, AMAZON, OSCARO, NORAUTO, shop('eurorepar', 'Eurorepar', 2), shop('feu-vert', 'Feu Vert', 2)];

const choose = (entry: CategoryShop): CategoryShop => ({ ...entry, chosen: true });
/** A list as the reader gives it, the named slugs chosen. */
const withChosen = (list: readonly CategoryShop[], ...slugs: string[]) =>
  list.map((entry) => (slugs.includes(entry.slug) ? choose(entry) : entry));

const shopsHref = (slugs: readonly string[]) => categoryListingPath(OIL, { brand: 'castrol', sort: 'name', shops: slugs });
const initials = (name: string) => `[${name.slice(0, 2).toUpperCase()}]`;
const strip = (list: readonly CategoryShop[], oil = true) => shopStripView(t, list, { oil, initials, shopsHref });
const drawnStrip = (list: readonly CategoryShop[], oil = true) => {
  const built = strip(list, oil);
  if (built === null) throw new Error('the strip was not drawn');
  return built;
};
const tienda = (href: string) => new URL(href, 'http://h.invalid').searchParams.getAll('tienda');

describe('toggledShops (D11)', () => {
  it('adds an unchosen shop to the chosen ones and removes a chosen one', () => {
    const list = withChosen(SIX, 'amazon');
    expect(toggledShops(list, 'autodoc')).toEqual(['amazon', 'autodoc']);
    expect(toggledShops(list, 'amazon')).toEqual([]);
  });

  it('keeps a chosen shop at 0 in the set, so turning another shop on or off never drops it', () => {
    const list = [...SIX, { ...shop('lejos', 'Lejos', 0), chosen: true }];
    expect(toggledShops(list, 'autodoc')).toEqual(['autodoc', 'lejos']);
  });
});

describe('shopStripView: when it draws (AC 12, 14, 43; D10)', () => {
  it('is null with no shop, with one shop, and with one shop chosen (the strip lists the shops of the list)', () => {
    expect(strip([])).toBeNull();
    expect(strip([AUTODOC])).toBeNull();
    expect(strip([choose(AUTODOC)])).toBeNull();
  });

  it('is null with one shop in the list beside a chosen shop at 0: a shop at 0 is no card', () => {
    expect(strip([AUTODOC, { ...shop('lejos', 'Lejos', 0), chosen: true }])).toBeNull();
  });

  it('draws with two shops, with or without a choice', () => {
    expect(drawnStrip([AUTODOC, AMAZON]).cards).toHaveLength(2);
    expect(drawnStrip(withChosen([AUTODOC, AMAZON], 'amazon')).cards).toHaveLength(2);
  });

  it('draws one card per shop of the list, in the reader order, and no card for a chosen shop at 0 (AC 14, 17)', () => {
    const list = [...withChosen(SIX, 'oscaro'), { ...shop('lejos', 'Lejos', 0), chosen: true }];
    expect(drawnStrip(list).cards.map((card) => card.key)).toEqual(SIX.map((entry) => entry.slug));
  });
});

describe('shopStripView: title and hint (AC 13, 46)', () => {
  it('says "N tiendas venden estos aceites" with the engine-oil filter set and "estos productos" otherwise', () => {
    expect(drawnStrip(SIX).title).toBe('6 tiendas venden estos aceites');
    expect(drawnStrip(SIX, false).title).toBe('6 tiendas venden estos productos');
  });

  it('counts the cards, not a chosen shop at 0', () => {
    const list = [AUTODOC, AMAZON, { ...shop('lejos', 'Lejos', 0), chosen: true }];
    expect(drawnStrip(list).title).toBe('2 tiendas venden estos aceites');
  });

  it('carries the owner\'s hint', () => {
    expect(drawnStrip(SIX).hint).toBe('Toca una para ver solo sus precios');
  });
});

describe('shopStripView: a card (AC 14 to 16, 19, 46; 03-ux § 6)', () => {
  const [autodoc, amazon, , norauto] = drawnStrip(withChosen(SIX, 'amazon')).cards;

  it('has the name, the tile initials of the given rule and "N productos"', () => {
    expect(autodoc).toMatchObject({ name: 'Autodoc', initials: '[AU]', products: '7 productos' });
    expect(drawnStrip([shop('a', 'A', 1), shop('b', 'B', 1)]).cards[0].products).toBe('1 producto');
  });

  it('tags a winning shop "Más barata en N", top for the top tag, and none at 0', () => {
    expect(autodoc.wins).toEqual({ text: 'Más barata en 6', top: true });
    expect(amazon.wins).toEqual({ text: 'Más barata en 1', top: false });
    expect(norauto.wins).toBeNull();
  });

  it('groups four-digit counts the Spanish way, in the count, the tag and the title (AC 46)', () => {
    const big = drawnStrip([top(shop('a', 'A', 1291, 1291)), shop('b', 'B', 12345)]);
    expect(big.cards[0].products).toBe('1.291 productos');
    expect(big.cards[0].wins?.text).toBe('Más barata en 1.291');
    expect(big.cards[1].products).toBe('12.345 productos');
  });

  it('marks the chosen card and only it (AC 19)', () => {
    expect(amazon.chosen).toBe(true);
    expect(autodoc.chosen).toBe(false);
  });

  it('names an unchosen card by its words and what a press does', () => {
    expect(autodoc.ariaLabel).toBe('Autodoc: 7 productos. Más barata en 6 productos. Pulsa para ver solo sus precios');
    expect(norauto.ariaLabel).toBe('Norauto: 3 productos. Pulsa para ver solo sus precios');
  });

  it('names a chosen card as chosen, and a single win in the singular', () => {
    expect(amazon.ariaLabel).toBe('Amazon: 6 productos. Más barata en 1 producto. Seleccionada, pulsa para quitar el filtro');
  });

  it('links an unchosen card to the chosen shops with it, and the chosen card to them without it (AC 5)', () => {
    expect(tienda(autodoc.href)).toEqual(['amazon', 'autodoc']);
    expect(tienda(amazon.href)).toEqual([]);
    // The rest of the state is the builder's: the brand and the sort the page passes are kept, no page.
    expect(autodoc.href).toBe('/categoria/aceite-de-motor?marca=castrol&tienda=amazon&tienda=autodoc&orden=nombre');
    expect(amazon.href).toBe('/categoria/aceite-de-motor?marca=castrol&orden=nombre');
  });
});

describe('shopBarView (AC 25; 05-design D10, D11)', () => {
  const clear = '/categoria/aceite-de-motor?marca=castrol';
  const bar = (list: readonly CategoryShop[]) => shopBarView(t, list, clear);

  it('is null with no shop chosen', () => {
    expect(bar(SIX)).toBeNull();
    expect(bar([])).toBeNull();
  });

  it('names one, two and four chosen shops in the list order, joined the Spanish way', () => {
    expect(bar(withChosen(SIX, 'oscaro'))?.text).toBe('Solo precios de Oscaro');
    expect(bar(withChosen(SIX, 'oscaro', 'autodoc'))?.text).toBe('Solo precios de Autodoc y Oscaro');
    expect(bar(withChosen(SIX, 'oscaro', 'autodoc', 'amazon'))?.text).toBe('Solo precios de Autodoc, Amazon y Oscaro');
    expect(bar(withChosen(SIX, 'norauto', 'oscaro', 'autodoc', 'amazon'))?.text).toBe(
      'Solo precios de Autodoc, Amazon, Oscaro y Norauto',
    );
  });

  it('names the first three and "N más" from five chosen shops', () => {
    expect(bar(withChosen(SIX, 'feu-vert', 'norauto', 'oscaro', 'autodoc', 'amazon'))?.text).toBe(
      'Solo precios de Autodoc, Amazon, Oscaro y 2 más',
    );
    expect(bar(SIX.map(choose))?.text).toBe('Solo precios de Autodoc, Amazon, Oscaro y 3 más');
  });

  it('names a chosen shop at 0 too (A6)', () => {
    expect(bar([AUTODOC, { ...shop('lejos', 'Lejos', 0), chosen: true }])?.text).toBe('Solo precios de Lejos');
  });

  it('carries "Ver todas las tiendas" to the href the page gives', () => {
    expect(bar(withChosen(SIX, 'oscaro'))?.clear).toEqual({ href: clear, label: 'Ver todas las tiendas' });
  });
});

// CR-1 (12-ux-review F-1, check 14; AC 19, 03-ux § 3.1): a chosen card is the same size as an unchosen one. The
// check used to sit in the count's flex row and took its width, so on a phone "15 productos" wrapped and the strip
// row grew 19 px. Pinned as stylesheet text: the check is out of the count's flow, drawn at its end, so
// the count text has the same width chosen or not, and nothing else in the count's rule changes with a choice.
describe('the chosen card keeps the unchosen size (CR-1)', () => {
  const css = readFileSync(path.join(process.cwd(), 'src/components/ShopStrip.module.css'), 'utf8')
    .replaceAll('\r\n', '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  /** The declarations of every rule whose selector list holds exactly `selector`, joined. */
  const ruleOf = (selector: string) =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors.split(',').map((one) => one.trim()).includes(selector))
      .map(([, , body]) => body)
      .join('\n');

  it('draws the check out of the count flow: absolute, inside a positioned count', () => {
    expect(ruleOf('.count')).toMatch(/position:\s*relative;/);
    expect(ruleOf('.check')).toMatch(/position:\s*absolute;/);
    // #601 section 7: at the end of the count line, clear of the tile.
    expect(ruleOf('.check')).toMatch(/right:\s*calc\(1px - var\(--space-1\)\);/);
  });

  it('sets no rule on the count or the text column that depends on the choice', () => {
    expect(css).not.toMatch(/data-chosen='true'\][^{]*\.(count|name|check)\b/);
  });
});
