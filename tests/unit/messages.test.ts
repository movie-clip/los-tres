import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import messages from '../../messages/es-ES.json';

// The code name, assembled so this file does not itself contain the literal.
const CODE_NAME = new RegExp(['los', 'tres'].join('[\\s_-]*'), 'i');

function lookup(key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
      messages,
    );
}

function collectStrings(node: unknown, into: string[] = []): string[] {
  if (typeof node === 'string') into.push(node);
  else if (node && typeof node === 'object') {
    for (const value of Object.values(node)) collectStrings(value, into);
  }
  return into;
}

/** Every string leaf as [dotted key, text], whatever the nesting. */
function leaves(node: unknown, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]];
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) => leaves(value, prefix ? `${prefix}.${key}` : key));
  }
  return [];
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe('messages/es-ES.json (C-8)', () => {
  it.each([
    'Metadata.title',
    'Metadata.description',
    'Home.heading',
    'Home.headingCar',
    'Home.tagline',
    'Home.subline',
    'Home.sublineOne',
    'Home.searchLabel',
    'Home.searchPlaceholder',
    'Home.searchButton',
    'Home.searchHint',
    'Home.exploreHeading',
    'Home.allLink',
    'Home.productCount',
    'Home.departmentCategories',
    'Home.emptyHeading',
    'Home.emptyBody',
    'Home.carHint',
    'Home.stepsHeading',
    'Home.step1Title',
    'Home.step1Body',
    'Home.step2Title',
    'Home.step2Body',
    'Home.step3Title',
    'Home.step3Body',
    'NotFound.heading',
    'NotFound.body',
    'NotFound.backHome',
    'NotFound.metaTitle',
  ])('has a non-empty string at %s', (key) => {
    const value = lookup(key);
    expect(typeof value).toBe('string');
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it('Metadata.title takes the {siteName} placeholder', () => {
    expect(lookup('Metadata.title')).toContain('{siteName}');
  });

  it('words the generic drawing label and retires the missing-image label (D-2, D-19)', () => {
    expect(lookup('Product.imageGeneric')).toBe('Ilustración genérica. No es una foto del producto.');
    expect(lookup('Product.imagePlaceholder')).toBeUndefined();
  });

  it('Home.heading is the promise and takes no placeholder', () => {
    expect(lookup('Home.heading')).not.toContain('{siteName}');
  });

  it('writes Home.productCount as an ICU plural: # in one, the grouped {countText} in other (S19.3 C3)', () => {
    const message = lookup('Home.productCount') as string;
    expect(message).toMatch(/^\{count, plural,/);
    expect(message).toMatch(/one\s*\{[^{}]*#[^{}]*\}/);
    expect(message).toMatch(/other\s*\{\{countText\} productos\}/);
  });

  it('writes the S19.3 subline with the grouped texts and a raw count for each plural (S19.3 C3)', () => {
    for (const key of ['Home.subline', 'Home.sublineOne']) {
      const message = lookup(key) as string;
      expect(message, key).toMatch(/^\{products, plural,/);
      expect(message, key).toContain('{productsText}');
      expect(message, key).not.toContain('#');
    }
    expect(lookup('Home.subline')).toMatch(/\{groups, plural,[\s\S]*\{groupsText\}/);
    expect(lookup('Home.sublineOne')).not.toMatch(/groups|departamento/);
    expect(lookup('Home.headingCar')).toContain('{car}');
    expect(lookup('Home.departmentCategories')).toContain('{name}');
  });

  it('retires the S17.4 and S18.3 home keys the S19.3 home no longer draws', () => {
    for (const key of ['categoriesHeading', 'groupAllLink', 'carBrowse']) {
      expect(lookup(`Home.${key}`), key).toBeUndefined();
    }
  });

  it('pins the eight Home keys of the S17.4 home that remain by containment, so a later key does not break it', () => {
    expect(Object.keys(messages.Home)).toEqual(
      expect.arrayContaining([
        'carHint',
        'stepsHeading',
        'step1Title',
        'step1Body',
        'step2Title',
        'step2Body',
        'step3Title',
        'step3Body',
      ]),
    );
  });

  it('retires the figures sentence: no Home key names a shops figure but the oil-change sum line (S19.3 AC 41, S19.8 D-6)', () => {
    expect(lookup('Home.figuresBoth')).toBeUndefined();
    expect(lookup('Home.figuresProducts')).toBeUndefined();
    for (const [key, text] of Object.entries(messages.Home)) {
      if (key !== 'oilChangeSum') expect(text, key).not.toMatch(/\{shops\b/);
    }
  });

  // S19.8 AC 37: the 17 approved strings of the oil-change block, exactly as the story's Copy section.
  it.each([
    ['oilChangeHeading', 'Cambio de aceite para tu {car}'],
    ['oilChangeHeadingNoModel', 'Cambio de aceite para tu coche'],
    ['oilChangeLead', 'El precio más bajo de cada pieza compatible con tu coche.'],
    ['oilChangePartOil', 'Aceite de motor'],
    ['oilChangePartOilFilter', 'Filtro de aceite'],
    ['oilChangePartAirFilter', 'Filtro de aire'],
    ['oilChangePartFuelFilter', 'Filtro de combustible'],
    ['oilChangePartCabinFilter', 'Filtro de habitáculo'],
    ['oilChangeShopAt', 'en {shop}'],
    ['oilChangeShopLabel', '{part}: {price} en {shop}'],
    ['oilChangeVolumeSpoken', 'Volumen: {volume}'],
    ['oilChangeSlotLine', 'Sin producto compatible'],
    ['oilChangeSlotLink', 'Ver la categoría'],
    ['oilChangeSlotLinkLabel', 'Ver la categoría: {part}'],
    ['oilChangeSum', 'Suma de las 5 piezas · una unidad de cada una, en {shops, plural, one {# tienda} other {# tiendas}}'],
    ['oilChangeMissing', 'Sin suma: falta alguna pieza compatible con tu coche'],
    ['oilChangeNote', 'Precios con IVA, de tiendas distintas; el envío no está incluido.'],
  ])('words Home.%s as approved (S19.8 AC 37)', (key, text) => {
    expect(lookup(`Home.${key}`)).toBe(text);
    expect(key + text).not.toMatch(/kit/i);
  });

  it('renders the oil-change sum line in the singular and the plural (S19.8 AC 13, 16)', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Home' } as never) as unknown as (
      key: string,
      values: Record<string, number>,
    ) => string;
    expect(t('oilChangeSum', { shops: 1 })).toBe('Suma de las 5 piezas · una unidad de cada una, en 1 tienda');
    expect(t('oilChangeSum', { shops: 4 })).toBe('Suma de las 5 piezas · una unidad de cada una, en 4 tiendas');
  });

  it('reuses the car and footer strings for the home car action and the financing link, with no Home copy of them (S17.4 D-E)', () => {
    const home = messages.Home as Record<string, string>;
    for (const duplicate of ['carLabel', 'carSelect', 'carChange', 'carChangeLabel', 'fundingLink']) {
      expect(home[duplicate]).toBeUndefined();
    }
    expect(messages.Car.groupLabel).toBe('Tu coche');
    expect(messages.Car.select).toBe('Selecciona tu coche');
    expect(messages.Car.change).toBe('Cambiar');
    expect(messages.Car.changeLabel).toBe('Cambiar mi coche');
    expect(messages.Footer.funding).toBe('Cómo nos financiamos');
  });

  it('words the header search and the car chip, and retires the two strings the chip replaced (S20.3)', () => {
    expect(messages.Search.headerPlaceholder).toBe('aceite 5W-30, filtro…');
    expect(messages.Search.closeLabel).toBe('Cerrar el buscador');
    const car = messages.Car as Record<string, string>;
    expect(car.short).toBe('{model} {generation}');
    expect(car.changeNamed).toBe('Cambiar mi coche: {car}');
    expect(car.removeLabel).toBe('Quitar mi coche');
    expect(car.selected).toBeUndefined();
    expect(car.remove).toBeUndefined();
  });

  it('words the recent car strings, with exactly the placeholders each fills (S19.9 D-21, AC 42)', () => {
    const car = messages.Car as Record<string, string>;
    expect(car.recentLabel).toBe('Tus coches recientes');
    expect(car.recentTitle).toBe('{make} {model}');
    expect(car.recentName).toBe('{make} {model} {engine}');
    expect(car.forgetLabel).toBe('Olvidar {car}');
    expect(car.recentForgotten).toBe('Olvidado: {car}.');
    expect(car.addVisible).toBe('+ Añadir');
    expect(car.addLabel).toBe('Añadir coche');
    const slots = (text: string) => (text.match(/\{[^}]*\}/g) ?? []).sort();
    expect(slots(car.recentTitle)).toEqual(['{make}', '{model}']);
    expect(slots(car.recentName)).toEqual(['{engine}', '{make}', '{model}']);
    expect(slots(car.forgetLabel)).toEqual(['{car}']);
    expect(slots(car.recentForgotten)).toEqual(['{car}']);
    for (const key of ['recentLabel', 'addVisible', 'addLabel']) expect(slots(car[key]), key).toEqual([]);
    expect(car.recentEngine).toBeUndefined();
  });

  it('writes none of the home strings inline in the page or its components (S17.4 AC 51, S19.3 AC 45)', () => {
    const files = ['src/app/(public)/page.tsx', 'src/components/HomeCarAction.tsx', 'src/components/HomeSteps.tsx', 'src/components/HomeDepartments.tsx', 'src/components/HomeOilChange.tsx'];
    // The plain strings of the Home namespace and of the Car and Footer strings the home reuses; the ICU ones carry placeholders.
    // Home.liveShortcut is exempt: its value "/" is in every import path, so a text scan cannot tell it from code (S19.4).
    const strings = [
      ...Object.entries(messages.Home)
        .filter(([key, text]) => key !== 'liveShortcut' && !/[{}<]/.test(text))
        .map(([, text]) => text),
      messages.Car.groupLabel,
      messages.Car.select,
      messages.Car.change,
      messages.Car.changeLabel,
      (messages.Car as Record<string, string>).recentLabel,
      (messages.Car as Record<string, string>).addVisible,
      (messages.Car as Record<string, string>).addLabel,
      messages.Footer.funding,
    ];
    for (const file of files) {
      // Comments may quote a string; only code is scanned.
      const code = readFileSync(path.resolve(process.cwd(), file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1');
      expect(code.length, file).toBeGreaterThan(0);
      for (const text of strings) expect(code, `${file}: ${text}`).not.toContain(text);
    }
  });

  it('contains the code name in no message', () => {
    for (const text of collectStrings(messages)) {
      expect(text).not.toMatch(CODE_NAME);
    }
  });

  it('contains the code name in no file under src/', () => {
    const offenders = listFiles(path.resolve(process.cwd(), 'src')).filter((file) =>
      CODE_NAME.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});

describe('messages/es-ES.json Product namespace (C-14)', () => {
  it.each([
    'Product.metaTitle',
    'Product.metaDescription',
    'Product.breadcrumbLabel',
    'Product.partNumber',
    'Product.ean',
    'Product.shopCount',
    'Product.similarHeading',
    'Product.offersHeading',
    'Product.vatIncluded',
    'Product.descriptionHeading',
    'Product.goToShop',
    'Product.imageGeneric',
    'Product.breadcrumbHome',
    'Product.cardFitsTag',
    'Product.tagsLabel',
    'Product.factFrom',
    'Product.factFromValue',
    'Product.factsShow',
    'Product.factsHide',
  ])('has a non-empty string at %s', (key) => {
    const value = lookup(key);
    expect(typeof value).toBe('string');
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it('words the S11.5 product copy and no longer has a brand label', () => {
    expect(lookup('Product.breadcrumbLabel')).toBe('Ruta de navegación');
    expect(lookup('Product.goToShopShort')).toBeUndefined();
    expect(lookup('Product.descriptionHeading')).toBe('Descripción');
    expect(lookup('Product.brand')).toBeUndefined();
  });

  it('takes the placeholders C-14 fixes', () => {
    expect(lookup('Product.metaTitle')).toContain('{title}');
    expect(lookup('Product.metaTitle')).toContain('{siteName}');
    expect(lookup('Product.metaDescription')).toContain('{title}');
    expect(lookup('Product.goToShop')).toContain('{shopName}');
  });

  it('writes the shop count as an ICU plural with one and other branches', () => {
    const message = lookup('Product.shopCount') as string;
    expect(message).toMatch(/^\{count, plural,/);
    expect(message).toMatch(/one\s*\{[^}]*#[^}]*\}/);
    expect(message).toMatch(/other\s*\{[^}]*#[^}]*\}/);
  });

  // S17.3 (AC 54, D-8): the three new strings are in the message file, with the placeholders the page fills and
  // no promise. The page reads them by these keys; nothing is written inline.
  // S19.13 retired the hero summary (AC 46): samePriceLine and savingLine are gone with it, and so are the
  // per-line keys the old shops list read (bestPrice, priceUpdatedOn); the shops block has its own copy below.
  it('words the S17.3 copy that is left exactly as the story fixes it', () => {
    expect(lookup('Product.similarHeading')).toBe('Productos similares');
    for (const key of ['samePriceLine', 'savingLine', 'bestPrice', 'priceUpdatedOn']) {
      expect(lookup(`Product.${key}`), key).toBeUndefined();
    }
  });

  it('promises nothing in the similar heading: no "ahorras", "descuento", "oferta" and no percent sign (D-8)', () => {
    for (const key of ['Product.similarHeading']) {
      expect(lookup(key) as string, key).not.toMatch(/ahorr|descuento|oferta|%/i);
    }
    // The heading is the same for every category: it names no brand, and the unbuilt variants are not keys (AC 54).
    expect(lookup('Product.similarHeading')).not.toContain('{');
    expect(lookup('Product.similarHeadingBrand')).toBeUndefined();
    expect(lookup('Product.savingOnly')).toBeUndefined();
  });

  it('reads the similar heading by its key in the product page, no longer the summary lines, and writes none of them inline (AC 46, 54)', () => {
    const read = (file: string) =>
      readFileSync(path.resolve(import.meta.dirname, '../..', file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
    const page = read('src/app/(public)/producto/[slug]/page.tsx');
    expect(page).toMatch(/\bt\(\s*'similarHeading'/);
    // S19.13 (AC 46): the hero summary is retired, so the page reads neither line.
    for (const key of ['savingLine', 'samePriceLine', 'vatIncluded', 'attributesHeading']) expect(page, key).not.toContain(`'${key}'`);
    for (const file of ['src/app/(public)/producto/[slug]/page.tsx', 'src/components/ProductHero.tsx', 'src/components/SimilarProducts.tsx']) {
      const code = read(file);
      expect(code, file).not.toMatch(/Productos similares|todas al mismo precio|de diferencia|tiendas?\b/);
    }
  });

  // S19.13 (AC 54, 03-ux § Copy, D-10): the shops block's copy, exactly as the spec words it. The spread's
  // amount is the argument `saving` inside the tag `amount`: a rich tag and an argument cannot share a name.
  it('words the S19.13 shops copy exactly as the spec fixes it', () => {
    expect(lookup('Product.goToShop')).toBe('Ir a {shopName}');
    expect(lookup('Product.spread')).toBe('Entre la más barata y la más cara hay <amount>{saving}</amount>.');
    expect(lookup('Product.samePrice')).toBe('Todas las tiendas tienen el mismo precio.');
    expect(lookup('Product.cheapestTag')).toBe('Más barata');
    expect(lookup('Product.difference')).toBe('+{amount}');
    expect(lookup('Product.differenceSpoken')).toBe('{amount} más que la más barata');
    expect(lookup('Product.ageNow')).toBe('hace un momento');
    expect(lookup('Product.ageMinutes')).toBe('hace {count} min');
    expect(lookup('Product.ageHours')).toBe('hace {count} h');
    expect(lookup('Product.ageDate')).toBe('el {date, date, medium}');
    expect(lookup('Product.note')).toMatch(/^\{count, plural, one \{Precio con IVA, actualizado \{age\}\.\} other \{Precios con IVA, actualizados \{age\}\.\}\} /);
  });

  it('says nothing of shipping, stock, arrival, a rating or a review in the S19.13 copy (AC 54)', () => {
    const keys = ['goToShop', 'spread', 'samePrice', 'cheapestTag', 'difference', 'differenceSpoken', 'note', 'ageNow', 'ageMinutes', 'ageHours', 'ageDate'];
    for (const key of keys) {
      expect(lookup(`Product.${key}`) as string, key).not.toMatch(/env[ií]o|stock|existencias|llega|entrega|valoraci|opini|reseña|estrella/i);
    }
  });

  // S19.13 T19.13.2 (AC 6, 10, 12, 15, 03-ux § Copy): the card and breadcrumb copy. The "Desde" price is the
  // argument `amount` inside the tag `price`: a rich tag and an argument cannot share a name (07-frontend).
  it('words the S19.13 card copy exactly as the spec fixes it', () => {
    expect(lookup('Product.breadcrumbHome')).toBe('Inicio');
    expect(lookup('Product.cardFitsTag')).toBe('Compatible con tu {car}');
    expect(lookup('Product.tagsLabel')).toBe('Datos principales');
    expect(lookup('Product.factFrom')).toBe('Desde');
    expect(lookup('Product.factFromValue')).toBe('<price>{amount}</price> en {shopName}');
    expect(lookup('Product.factsShow')).toBe('Mostrar más datos');
    expect(lookup('Product.factsHide')).toBe('Mostrar menos');
  });

  // S19.13 T19.13.3 (AC 36, 03-ux § Copy): the bar's caption, the owner's string, and nothing of shipping or stock.
  it('words the best-price bar caption exactly as the spec fixes it', () => {
    expect(lookup('Product.barCaption')).toBe('Mejor precio · {shopName}');
    expect(lookup('Product.barCaption') as string).not.toMatch(/env[ií]o|stock|existencias|llega|entrega|valoraci|opini|reseña|estrella/i);
  });

  it('renders the "Desde" value through a rich tag with the price inside it', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
    expect(t.markup('factFromValue', { amount: '11,49 €', shopName: 'Tienda Uno', price: (chunks) => `[${chunks}]` })).toBe('[11,49 €] en Tienda Uno');
  });

  it('has retired the Características heading and its four row labels, and keeps the approvals label (AC 14)', () => {
    expect(lookup('Product.attributesHeading')).toBeUndefined();
    for (const key of ['viscosity', 'volume', 'acea', 'oilType']) expect(lookup(`Product.attributeLabel.${key}`), key).toBeUndefined();
    expect(lookup('Product.attributeLabel.approvals')).toBe('Homologaciones');
  });

  it('says nothing of shipping, stock, arrival, a rating or a review in the S19.13 card copy (AC 13, 54)', () => {
    for (const key of ['breadcrumbHome', 'cardFitsTag', 'tagsLabel', 'factFrom', 'factFromValue', 'factsShow', 'factsHide']) {
      expect(lookup(`Product.${key}`) as string, key).not.toMatch(/env[ií]o|stock|existencias|llega|entrega|valoraci|opini|reseña|estrella|nuevo/i);
    }
  });

  it('renders the spread through a rich tag with its amount inside it', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
    expect(t.markup('spread', { saving: '5,45 €', amount: (chunks) => `[${chunks}]` })).toBe('Entre la más barata y la más cara hay [5,45 €].');
  });

  it.each(['Category.brandChipLabel', 'Category.brandChipSelectedLabel'])(
    'writes %s with an ICU plural on the count: # in one, the grouped {countText} in other (S19.5 C2)',
    (key) => {
      const message = lookup(key) as string;
      expect(message).toMatch(/\{count, plural,/);
      expect(message).toMatch(/one\s*\{[^}]*#[^}]*\}/);
      expect(message).toMatch(/other\s*\{\{countText\} productos\}/);
    },
  );

  it('puts no price and no mention of shipping in the copy', () => {
    const product = collectStrings((messages as Record<string, unknown>).Product).join(' | ');
    expect(product).not.toMatch(/\d+[.,]\d{2}\s*€/);
    expect(product).not.toMatch(/env[ií]o/i);
  });
});

describe('messages/es-ES.json Category namespace (S5.1)', () => {
  it.each([
    'Category.metaTitle',
    'Category.metaTitlePaged',
    'Category.metaDescription',
    'Category.metaCount',
    'Category.paginationLabel',
    'Category.previousPage',
    'Category.nextPage',
    'Category.pageIndicator',
    'Category.priceFrom',
    'Category.brandGroupLabel',
    'Category.brandGroupName',
    'Category.brandChipLabel',
    'Category.brandChipSelectedLabel',
    'Category.brandMore',
    'Category.sortLabel',
    'Category.sortPriceAsc',
    'Category.sortPriceDesc',
    'Category.sortName',
    'Category.specRef',
    'Category.noMatchAction',
  ])('has a non-empty string at %s', (key) => {
    const value = lookup(key);
    expect(typeof value).toBe('string');
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it('takes the placeholders the page passes', () => {
    expect(lookup('Category.metaTitle')).toContain('{category}');
    expect(lookup('Category.metaTitle')).toContain('{siteName}');
    expect(lookup('Category.metaTitlePaged')).toContain('{page}');
    expect(lookup('Category.metaDescription')).toContain('{category}');
    expect(lookup('Category.pageIndicator')).toContain('{page}');
    expect(lookup('Category.pageIndicator')).toContain('{pages}');
    expect(lookup('Category.brandChipLabel')).toContain('{brand}');
    expect(lookup('Category.brandChipSelectedLabel')).toContain('{brand}');
    expect(lookup('Category.brandMore')).toContain('{count}');
    expect(lookup('Category.specRef')).toContain('{partNumber}');
  });

  // S20.5 (AC 21, 56): the meta line under the title, the count grouped from four digits by countText and the VAT
  // statement in full; never with the page. It replaces the toolbar's "· IVA incl." count (S19.5 AC 31).
  it('writes Category.metaCount as an ICU plural with countText in other, the full VAT statement and no page', () => {
    const message = lookup('Category.metaCount') as string;
    expect(message).toBe('{count, plural, one {# producto} other {{countText} productos}} · Precios con IVA incluido');
    expect(message).not.toMatch(/\{page\}|\{pages\}|Página|IVA incl\./);
  });

  it.each(['summary', 'summaryPaged', 'sortSubmit', 'sortApplyHint', 'toolbarCount'])('retires Category.%s with the select and the results card (S19.5)', (key) => {
    expect((messages as Record<string, Record<string, unknown>>).Category).not.toHaveProperty(key);
  });

  // S17.1 (AC 46, DD-12): the "all" options are gone with their strings, and the brand's name for the remove chip is new.
  it('has no Category.brandAll: "Todas las marcas" is retired with the option (AC 14, 46)', () => {
    const category = (messages as Record<string, unknown>).Category as Record<string, unknown>;
    expect(category).not.toHaveProperty('brandAll');
    expect(collectStrings(category).join(' | ')).not.toMatch(/Todas las marcas|Cualquier/);
  });

  it('names the brand group "marca" for the remove chip, a lower-case noun like the three group names (AC 23, 46)', () => {
    expect(lookup('Category.brandGroupName')).toBe('marca');
    expect(lookup('Category.brandGroupLabel')).toBe('Marca');
  });

  it('says "Aplicar" on the Precio button alone: every other group applies at once (AC 9, 46, D-14; S17.7 D-4)', () => {
    const saying = leaves((messages as Record<string, unknown>).Category).filter(([, value]) => /Aplicar/.test(value));
    expect(saying).toEqual([['priceApply', 'Aplicar']]);
  });

  it('puts no price and no mention of shipping in the copy', () => {
    const category = collectStrings((messages as Record<string, unknown>).Category).join(' | ');
    expect(category).not.toMatch(/\d+[.,]\d{2}\s*€/);
    expect(category).not.toMatch(/env[ií]o/i);
  });
});

// S17.2 (AC 52): the eight strings of the engine-oil row, the per-litre sort and its note. The component tests read
// them from the file, so a key renamed in both places would pass there; this pins the keys, the placeholders and the
// words the story gives, and that no volume or per-litre text is written in a message (AC 21, 52).
describe('messages/es-ES.json Category per-litre keys (S17.2, AC 52)', () => {
  const KEYS = [
    'Category.sortPricePerLitre',
    'Category.sortNoVolumeNote',
    'Category.pricePerLitre',
    'Category.pricePerLitreSpoken',
    'Category.tagsLabel',
    'Category.tagAcea',
    'Category.tagAceaMore',
    'Category.tagAceaMoreSpoken',
  ];

  it.each(KEYS)('has a non-empty string at %s', (key) => {
    const value = lookup(key);
    expect(typeof value).toBe('string');
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it.each([
    ['Category.sortPricePerLitre', 'Menor precio por litro'],
    ['Category.sortNoVolumeNote', 'Los productos sin volumen indicado aparecen al final.'],
    ['Category.pricePerLitre', '{price}/L'],
    ['Category.pricePerLitreSpoken', '{price} por litro'],
    ['Category.tagsLabel', 'Características'],
    ['Category.tagAcea', 'ACEA {tokens}'],
    ['Category.tagAceaMore', '+{count}'],
  ])('writes %s as the story gives it', (key, text) => {
    expect(lookup(key)).toBe(text);
  });

  it('writes the spoken twin of "+N" as an ICU plural: "y 1 norma más", "y 2 normas más"', () => {
    const message = lookup('Category.tagAceaMoreSpoken') as string;
    expect(message).toMatch(/\{count, plural,/);
    // The real translator reads it: icuPlural of the support module stops at the first closing brace.
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
    expect(t('tagAceaMoreSpoken', { count: 1 })).toBe('y 1 norma más');
    expect(t('tagAceaMoreSpoken', { count: 2 })).toBe('y 2 normas más');
  });

  it('keeps the unit "L" and the written volume out of the messages: the one formatter writes a volume (AC 21, 22)', () => {
    const category = collectStrings((messages as Record<string, unknown>).Category).join(' | ');
    expect(category).not.toMatch(/\d+(?:,\d+)?\s?[lL]\b(?!\w)/);
  });
});

// S19.6 TT-11 (AC 42, 45; story § Copy, 05-design § Header count): the eleven keys of the listing card, their words
// and placeholders, and no shipping, delivery, stock, rating or review word in them. The keys the card reuses
// (Product.shopCount, cheapestTag, difference, differenceSpoken, samePrice; Fit.markFits, markNoFit) are pinned by
// their own describes above and are not changed.
describe('messages/es-ES.json Category listing card keys (S19.6, AC 42, 45)', () => {
  it.each([
    ['Category.shopLinkBest', 'Ir a la tienda'],
    ['Category.shopLinkBestName', 'Ir a la tienda {shopName}'],
    ['Category.shopLinkOther', 'Ver'],
    ['Category.shopLinkOtherName', 'Ver {shopName}'],
    ['Category.cardSaving', 'Ahorras {amount} frente a la tienda más cara'],
    ['Category.cardMore', '{count, plural, one {Ver # más} other {Ver {countText} más}}'],
    ['Category.cardMoreName', '{count, plural, one {Ver # más de {title}} other {Ver {countText} más de {title}}}'],
    ['Category.cardLess', 'Ver menos'],
    ['Category.cardLessName', 'Ver menos de {title}'],
    ['Category.tagBestPerLitre', 'Mejor €/L'],
    ['Category.tagBestPerLitreSpoken', 'Mejor precio por litro'],
  ])('writes %s as the story gives it', (key, text) => {
    expect(lookup(key)).toBe(text);
  });

  it('reads the control\'s count through countArgs: "Ver 1 más", "Ver 2 más", a grouped count past a thousand', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
    expect(t('cardMore', { count: 1, countText: '1' })).toBe('Ver 1 más');
    expect(t('cardMore', { count: 2, countText: '2' })).toBe('Ver 2 más');
    expect(t('cardMore', { count: 1291, countText: '1.291' })).toBe('Ver 1.291 más');
    expect(t('cardMoreName', { count: 2, countText: '2', title: 'Filtro X' })).toBe('Ver 2 más de Filtro X');
  });

  it('says no shipping, delivery, stock, rating, review or discount in the new keys', () => {
    const keys = ['shopLinkBest', 'shopLinkBestName', 'shopLinkOther', 'shopLinkOtherName', 'cardSaving', 'cardMore',
      'cardMoreName', 'cardLess', 'cardLessName', 'tagBestPerLitre', 'tagBestPerLitreSpoken'];
    const text = keys.map((key) => lookup(`Category.${key}`) as string).join(' | ');
    expect(text).not.toMatch(/env[ií]o|entrega|stock|existencias|valoraci|opini|reseña|descuento|oferta/i);
  });
});

// S19.12 T19.12.4, TT-17 card keys (AC 52; story § Copy, 03-ux § 6): the three strings of a card whose shops the
// filter narrowed, their placeholders, and no shipping, delivery, stock, rating or discount word in them. None starts
// with "filter", so the exact filter-key set below does not move.
describe('messages/es-ES.json Category filtered card keys (S19.12, AC 52)', () => {
  it.each([
    ['Category.cardShopsHidden', '{count, plural, one {· # oculta por filtros} other {· # ocultas por filtros}}'],
    ['Category.cardCheapestHidden', 'Sin filtros es más barato en {shop}: {price}'],
    ['Category.cardSavingShown', 'Ahorras {amount} frente a la más cara de estas tiendas'],
  ])('writes %s as the story gives it', (key, text) => {
    expect(lookup(key)).toBe(text);
  });

  it('fills the placeholders the card passes: the singular, the plural, the shop and price, the amount', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
    expect(t('cardShopsHidden', { count: 1 })).toBe('· 1 oculta por filtros');
    expect(t('cardShopsHidden', { count: 2 })).toBe('· 2 ocultas por filtros');
    expect(t('cardCheapestHidden', { shop: 'Oscaro', price: '8,90 €' })).toBe('Sin filtros es más barato en Oscaro: 8,90 €');
    expect(t('cardSavingShown', { amount: '0,70 €' })).toBe('Ahorras 0,70 € frente a la más cara de estas tiendas');
  });

  it('keeps cardSaving for a card that hides nothing', () => {
    expect(lookup('Category.cardSaving')).toBe('Ahorras {amount} frente a la tienda más cara');
  });

  it('says no shipping, delivery, stock, rating, review or discount in the new keys', () => {
    const text = ['cardShopsHidden', 'cardCheapestHidden', 'cardSavingShown']
      .map((key) => lookup(`Category.${key}`) as string)
      .join(' | ');
    expect(text).not.toMatch(/env[ií]o|entrega|stock|existencias|valoraci|opini|reseña|descuento|oferta/i);
  });
});

// S19.12 T19.12.5, TT-17 strip keys (AC 46, 52; story § Copy, 03-ux § 6): the strip, the shop card, the Tienda
// group, the bar and the shop no-match card. The owner's strings are kept as written; the placeholders are the ones
// the views pass; four-digit counts print grouped; no shipping, stock, rating or discount word. None starts with
// "filter", so the exact filter-key set below does not move.
describe('messages/es-ES.json Category shop strip keys (S19.12, AC 46, 52)', () => {
  const STRIP_KEYS: [string, string][] = [
    ['shopStripTitleOil', '{count, plural, one {# tienda vende estos aceites} other {{countText} tiendas venden estos aceites}}'],
    ['shopStripTitle', '{count, plural, one {# tienda vende estos productos} other {{countText} tiendas venden estos productos}}'],
    ['shopStripHint', 'Toca una para ver solo sus precios'],
    ['shopCardProducts', '{count, plural, one {# producto} other {{countText} productos}}'],
    ['shopCardWins', 'Más barata en {countText}'],
    ['shopCardLabel', '{shop}: {products}.{wins, plural, =0 {} one { Más barata en # producto.} other { Más barata en {winsText} productos.}} Pulsa para ver solo sus precios'],
    ['shopCardSelectedLabel', '{shop}: {products}.{wins, plural, =0 {} one { Más barata en # producto.} other { Más barata en {winsText} productos.}} Seleccionada, pulsa para quitar el filtro'],
    ['shopGroupLabel', 'Tienda'],
    ['shopChipLabel', '{shop}: {count, plural, one {# producto} other {{countText} productos}}'],
    ['shopChipSelectedLabel', '{shop}: {count, plural, one {# producto} other {{countText} productos}}. Seleccionada, pulsa para quitar el filtro'],
    ['shopMore', 'Más tiendas ({count})'],
    ['shopBar', 'Solo precios de {shops}'],
    ['shopBarRest', '{count} más'],
    ['shopBarClear', 'Ver todas las tiendas'],
    ['shopNoMatchHeading', 'Ninguna tienda tiene estos productos con esos filtros.'],
    ['shopNoMatchBody', 'Prueba con otras tiendas o borra los filtros para ver todos los productos.'],
  ];

  it.each(STRIP_KEYS)('writes Category.%s as the story gives it', (key, text) => {
    expect(lookup(`Category.${key}`)).toBe(text);
  });

  it('fills the placeholders the views pass, singular and plural, four digits grouped (AC 46)', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
    expect(t('shopStripTitleOil', { count: 1, countText: '1' })).toBe('1 tienda vende estos aceites');
    expect(t('shopStripTitleOil', { count: 6, countText: '6' })).toBe('6 tiendas venden estos aceites');
    expect(t('shopStripTitle', { count: 1291, countText: '1.291' })).toBe('1.291 tiendas venden estos productos');
    expect(t('shopCardProducts', { count: 1, countText: '1' })).toBe('1 producto');
    expect(t('shopCardProducts', { count: 1291, countText: '1.291' })).toBe('1.291 productos');
    expect(t('shopCardWins', { countText: '1.291' })).toBe('Más barata en 1.291');
    expect(t('shopCardLabel', { shop: 'Norauto', products: '3 productos', wins: 0, winsText: '0' })).toBe(
      'Norauto: 3 productos. Pulsa para ver solo sus precios',
    );
    expect(t('shopCardSelectedLabel', { shop: 'Amazon', products: '6 productos', wins: 1, winsText: '1' })).toBe(
      'Amazon: 6 productos. Más barata en 1 producto. Seleccionada, pulsa para quitar el filtro',
    );
    expect(t('shopCardLabel', { shop: 'Autodoc', products: '7 productos', wins: 1291, winsText: '1.291' })).toBe(
      'Autodoc: 7 productos. Más barata en 1.291 productos. Pulsa para ver solo sus precios',
    );
    expect(t('shopChipSelectedLabel', { shop: 'Autodoc', count: 7, countText: '7' })).toBe(
      'Autodoc: 7 productos. Seleccionada, pulsa para quitar el filtro',
    );
    expect(t('shopMore', { count: 3 })).toBe('Más tiendas (3)');
    expect(t('shopBar', { shops: 'Amazon y Autodoc' })).toBe('Solo precios de Amazon y Autodoc');
    expect(t('shopBarRest', { count: '2' })).toBe('2 más');
  });

  it('says no shipping, delivery, stock, rating, review or discount in the new keys', () => {
    const text = STRIP_KEYS.map(([key]) => lookup(`Category.${key}`) as string).join(' | ');
    expect(text).not.toMatch(/env[ií]o|entrega|stock|existencias|valoraci|opini|reseña|descuento|oferta/i);
  });

  it('starts no new key with "filter" (03-ux § 6)', () => {
    expect(STRIP_KEYS.filter(([key]) => key.startsWith('filter'))).toEqual([]);
  });
});

// S17.7 (AC 46, 49, 50, 73; D-40): the strings that choose their words. Every branch of the three selects through the
// real translator, with the no-break spaces the story writes: before "€", and in the hint so no line ends on "a".
describe('messages/es-ES.json Category price keys (S17.7)', () => {
  const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
  const NB = '\u00a0';

  it.each([
    ['both', `50 a 90${NB}€`],
    ['from', `desde 50${NB}€`],
    ['to', `hasta 90${NB}€`],
    ['equal', `50${NB}€`],
  ])('priceRange writes a range of kind %s', (kind, text) => {
    const range = t('priceRange', { kind, from: '50', to: '90' });
    expect(range).toBe(text);
    expect(t('priceChip', { range })).toBe(`Precio: ${text}`);
  });

  it.each([
    ['both', `Ningún producto tiene su mejor precio entre 60 y 90${NB}€.`],
    ['from', `Ningún producto tiene su mejor precio en 60${NB}€ o más.`],
    ['to', `Ningún producto tiene su mejor precio en 90${NB}€ o menos.`],
    ['equal', `Ningún producto tiene su mejor precio en 60${NB}€.`],
  ])('priceNoMatchHeading writes a range of kind %s (D-40)', (kind, text) => {
    expect(t('priceNoMatchHeading', { kind, from: '60', to: '90' })).toBe(text);
  });

  it.each([
    ['from', '«Desde» no es un importe válido y no se ha aplicado. Prueba con 25 o 25,50.'],
    ['to', '«Hasta» no es un importe válido y no se ha aplicado. Prueba con 25 o 25,50.'],
    ['both', '«Desde» y «Hasta» no son importes válidos y no se han aplicado. Prueba con 25 o 25,50.'],
  ])('priceInvalid names the bad end: %s', (which, text) => {
    expect(t('priceInvalid', { which })).toBe(text);
  });

  it('binds the hint from "de" to its highest price, and the empty card says the same scale', () => {
    const scale = { min: `6,50${NB}€`, max: `54,90${NB}€` };
    expect(t('priceHint', scale)).toBe(`En esta categoría: de${NB}6,50${NB}€${NB}a${NB}54,90${NB}€`);
    expect(t('priceNoMatchBodyRange', scale)).toBe(
      `Los mejores precios de esta categoría van de 6,50${NB}€ a 54,90${NB}€. ${messages.Category.priceNoMatchBody}`,
    );
  });
});

// S15.5 (04-ux § Copy) and D-1 of the 2026-11-29 run: the filter copy of the Category namespace. The component and
// view tests read these strings from the file, so a key renamed in both places would pass there; this pins the keys.
describe('messages/es-ES.json Category filter keys (S15.5, D-1)', () => {
  const GROUP_KEYS = ['acea', 'viscosity', 'volume'];
  const PER_GROUP = ['filterDataName', 'filterGroup', 'filterGroupName', 'filterMore'];
  const SCALARS = [
    'filtersLabel',
    'filtersButtonCount',
    'filtersButtonLabel',
    'filterNoOptions',
    'filterOptionLabel',
    'filterOptionSelectedLabel',
    'filterActiveLabel',
    'filterRemoveLabel',
    'filterRemoveAll',
    'filterLeftOutNote',
    'filterNoMatchHeading',
    'filterNoMatchBody',
    'filterNoMatchAction',
  ];
  const category = (messages as Record<string, unknown>).Category as Record<string, unknown>;

  it('holds exactly these filter keys, so an added or dropped one is a decision made here', () => {
    expect(
      Object.keys(category)
        .filter((key) => key.startsWith('filter'))
        .sort(),
    ).toEqual([...SCALARS, ...PER_GROUP].sort());
  });

  it.each(SCALARS.map((key) => `Category.${key}`))('has a non-empty string at %s', (key) => {
    const value = lookup(key);
    expect(typeof value).toBe('string');
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it.each(PER_GROUP)('has Category.%s for exactly the three groups, each a non-empty string', (key) => {
    const node = category[key] as Record<string, unknown>;
    expect(Object.keys(node).sort()).toEqual(GROUP_KEYS);
    for (const group of GROUP_KEYS) {
      expect(typeof node[group], `${key}.${group}`).toBe('string');
      expect((node[group] as string).trim().length, `${key}.${group}`).toBeGreaterThan(0);
    }
  });

  it('takes the placeholders the components pass', () => {
    for (const group of GROUP_KEYS) expect(lookup(`Category.filterMore.${group}`)).toContain('{count}');
    for (const key of ['Category.filterOptionLabel', 'Category.filterOptionSelectedLabel']) {
      for (const name of ['{value}', '{group}', '{count']) expect(lookup(key), key).toContain(name);
    }
    expect(lookup('Category.filtersButtonCount')).toContain('{count}');
    expect(lookup('Category.filtersButtonLabel')).toContain('{count');
    expect(lookup('Category.filterRemoveLabel')).toContain('{group}');
    expect(lookup('Category.filterRemoveLabel')).toContain('{value}');
    expect(lookup('Category.filterLeftOutNote')).toContain('{count');
    expect(lookup('Category.filterLeftOutNote')).toContain('{what}');
  });

  it.each(['Category.filterLeftOutNote'])(
    'writes %s as an ICU plural with one and other branches',
    (key) => {
      const message = lookup(key) as string;
      expect(message).toMatch(/^\{count, plural,/);
      expect(message).toMatch(/one\s*\{[^}]*#/);
      expect(message).toMatch(/other\s*\{[^}]*(?:#|\{countText\})/);
    },
  );

  it('prints the grouped {countText} in the other branch of the left-out note (S19.5 C2)', () => {
    expect(lookup('Category.filterLeftOutNote')).toMatch(/other\s*\{\{countText\} productos no aparecen/);
  });

  // S17.1 (AC 46, DD-12): the "Cualquier ..." strings left with the "all" options; the exact-set pin above proves the
  // key is gone, this names it.
  it('has no Category.filterAll: "Cualquier viscosidad", "Cualquier volumen" and "Cualquier norma" are retired (AC 14, 46)', () => {
    expect(category).not.toHaveProperty('filterAll');
  });

  // S19.5 (03-ux § Copy, D-3 A3): one wording for every remove-all control, the new empty copy, the sheet's button.
  it.each([
    ['Category.filterActiveLabel', 'Quitar:'],
    ['Category.filterRemoveAll', 'Borrar filtros'],
    ['Category.filterNoMatchHeading', 'Nada coincide con esos filtros'],
    ['Category.filterNoMatchAction', 'Borrar filtros'],
    ['Category.noMatchAction', 'Borrar filtros'],
    ['Category.filtersButtonCount', 'Filtros · {count}'],
    ['Category.filtersButtonLabel', 'Filtros, {count, plural, one {# seleccionado} other {# seleccionados}}'],
    ['Category.sheetClose', 'Cerrar'],
  ])('writes %s as 03-ux § Copy gives it (S19.5)', (key, text) => {
    expect(lookup(key)).toBe(text);
  });

  // S20.8 (§ Copy, AC 18, 25): the filter-empty sentences are plurals on the number of active filters.
  it('writes the filter-empty sentences as plurals on the active filters (S20.8)', () => {
    const tCategory = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
    const tSearch = createTranslator({ locale: 'es-ES', messages, namespace: 'Search' });
    expect(tCategory('filterNoMatchBody', { count: 1 })).toBe(
      'Ningún producto cumple ese filtro. Bórralo para ver todos los productos.',
    );
    expect(tCategory('filterNoMatchBody', { count: 2 })).toBe(
      'Ningún producto cumple todos esos filtros a la vez. Prueba a quitar uno o borra todos para ver todos los productos.',
    );
    expect(tSearch('filterEmptyBody', { term: 'filtro', count: 1 })).toBe(
      'Hay productos para «filtro», pero ninguno cumple ese filtro. Bórralo para verlos.',
    );
    expect(tSearch('filterEmptyBody', { term: 'filtro', count: 2 })).toBe(
      'Hay productos para «filtro», pero ninguno cumple todos esos filtros a la vez. Prueba a quitar uno o borra todos para verlos.',
    );
  });

  it('names the "Filtros" button by its visible word first (S19.5 AC 37)', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' });
    expect(t('filtersButtonLabel', { count: 1 })).toBe('Filtros, 1 seleccionado');
    expect(t('filtersButtonLabel', { count: 2 })).toBe('Filtros, 2 seleccionados');
    expect(t('filtersButtonLabel', { count: 2 }).startsWith(lookup('Category.filtersLabel') as string)).toBe(true);
  });

  it.each(['filterRemoveAllLabel', 'filtersSelected'])('retires Category.%s with the bar and its count chip (S19.5)', (key) => {
    expect(category).not.toHaveProperty(key);
  });

  it('writes the remove-chip name over a group and a value, the group being the brand\'s "marca" too (AC 23)', () => {
    expect(lookup('Category.filterRemoveLabel')).toBe('Quitar filtro: {group} {value}');
  });

  it('writes the line of an empty group (D-1) as plain text, one sentence, with no placeholder', () => {
    const line = lookup('Category.filterNoOptions') as string;
    expect(line).toBe('Sin opciones con tu selección.');
    expect(line).not.toMatch(/[{}]/);
  });
});

describe('messages/es-ES.json Search and Error namespaces (S5.4)', () => {
  it.each([
    'Search.metaTitle',
    'Search.metaTitleTerm',
    'Search.metaTitleTermPaged',
    'Search.heading',
    'Search.formLabel',
    'Search.fieldLabel',
    'Search.hint',
    'Search.button',
    'Search.summary',
    'Search.summaryPaged',
    'Search.promptHeading',
    'Search.promptBody',
    'Search.noResultsHeading',
    'Search.noResultsBody',
    'Search.summaryCarPrefix',
    'Search.allOutHeading',
    'Search.allOutBody',
    'Search.filterEmptyHeading',
    'Search.filterEmptyBody',
    'Search.shopRemoveLabel',
    'Search.headerPlaceholder',
    'Search.closeLabel',
    'Error.heading',
    'Error.body',
    'Error.retry',
    'Error.retrying',
    'Error.metaTitle',
  ])('has a non-empty string at %s', (key) => {
    const value = lookup(key);
    expect(typeof value).toBe('string');
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it('has no Search key the list above does not know', () => {
    expect(Object.keys((messages as Record<string, unknown>).Search as object).sort()).toEqual(
      [
        'metaTitle',
        'metaTitleTerm',
        'metaTitleTermPaged',
        'heading',
        'formLabel',
        'fieldLabel',
        'hint',
        'button',
        'headerPlaceholder',
        'closeLabel',
        'summary',
        'summaryPaged',
        'promptHeading',
        'promptBody',
        'noResultsHeading',
        'noResultsBody',
        'summaryCarPrefix',
        'allOutHeading',
        'allOutBody',
        'filterEmptyHeading',
        'filterEmptyBody',
        'shopRemoveLabel',
      ].sort(),
    );
  });

  it('takes the placeholders the page passes', () => {
    expect(lookup('Search.metaTitle')).toContain('{siteName}');
    expect(lookup('Search.metaTitleTerm')).toContain('{term}');
    expect(lookup('Search.metaTitleTerm')).toContain('{siteName}');
    expect(lookup('Search.metaTitleTermPaged')).toContain('{term}');
    expect(lookup('Search.metaTitleTermPaged')).toContain('{page}');
    expect(lookup('Search.metaTitleTermPaged')).toContain('{siteName}');
    expect(lookup('Search.summary')).toContain('{term}');
    expect(lookup('Search.summaryPaged')).toContain('{term}');
    expect(lookup('Search.summaryPaged')).toContain('{page}');
    expect(lookup('Search.summaryPaged')).toContain('{pages}');
    expect(lookup('Search.noResultsBody')).toContain('{term}');
    expect(lookup('Search.filterEmptyBody')).toContain('{term}');
    expect(lookup('Search.shopRemoveLabel')).toContain('{shop}');
  });

  it.each(['Search.summary', 'Search.summaryPaged'])(
    'writes %s as an ICU plural: # in one, the grouped {countText} in other (S19.5 C2)',
    (key) => {
      const message = lookup(key) as string;
      expect(message).toMatch(/^\{count, plural,/);
      expect(message).toMatch(/one\s*\{[^}]*#[^}]*\}/);
      expect(message).toMatch(/other\s*\{\{countText\} productos\}/);
    },
  );

  it('renders the summary with the term in guillemets and the right plural', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Search' });
    expect(t('summary', { count: 1, countText: '1', term: 'filtro' })).toBe('1 producto para «filtro»');
    expect(t('summary', { count: 5, countText: '5', term: 'filtro' })).toBe('5 productos para «filtro»');
  });

  it('the prompt and the hint name no placeholder', () => {
    for (const key of ['Search.promptHeading', 'Search.promptBody', 'Search.hint', 'Error.heading', 'Error.body']) {
      expect(lookup(key), key).not.toMatch(/\{/);
    }
  });

  it('has the error page keys of S20.8, with the approved copy (AC 46)', () => {
    expect(Object.keys((messages as Record<string, unknown>).Error as object).sort()).toEqual(
      ['heading', 'body', 'retry', 'retrying', 'metaTitle'].sort(),
    );
    expect(lookup('Error.body')).toBe(
      'No se ha podido mostrar esta página. Reinténtalo ahora o vuelve al inicio; si sigue igual, prueba de nuevo en unos minutos.',
    );
    expect(lookup('Error.retry')).toBe('Reintentar');
    expect(lookup('Error.retrying')).toBe('Reintentando…');
    expect(lookup('Error.metaTitle')).toBe('Ha ocurrido un error | {siteName}');
  });

  it('has the not-found and browse keys of S20.8, with the approved copy, and retires Search.browseAction (AC 46)', () => {
    expect(lookup('NotFound.body')).toBe(
      'Puede que la dirección esté mal escrita o que la página ya no esté disponible. Busca lo que necesitas o elige una categoría.',
    );
    expect(Object.keys((messages as Record<string, unknown>).Empty as object).sort()).toEqual(['browseAll', 'browseHeading']);
    expect(lookup('Empty.browseHeading')).toBe('Explorar por categoría');
    expect(lookup('Empty.browseAll')).toBe('Ver todo el catálogo');
    expect(lookup('Search.browseAction')).toBeUndefined();
  });

  it('Home.searchNotice is gone', () => {
    expect((messages.Home as Record<string, unknown>).searchNotice).toBeUndefined();
  });
});

describe('legal pages messages (S9.3)', () => {
  const keysOf = (namespace: string): string[] =>
    Object.keys((messages as unknown as Record<string, Record<string, string>>)[namespace] ?? {});

  it.each([
    ['Footer', ['about', 'categoriesLabel', 'infoLabel', 'copyright', 'legalNotice', 'privacy', 'funding']],
    ['DemoNotice', ['body', 'short']],
    [
      'LegalNotice',
      [
        'metaTitle', 'heading', 'intro', 'holder', 'nif', 'address', 'email', 'registry',
        'objectHeading', 'objectBody', 'pricesHeading', 'pricesBody', 'demoHeading', 'demoBody',
        'ipHeading', 'ipBody', 'linksHeading', 'linksBody', 'lawHeading', 'lawBody',
      ],
    ],
    [
      'Privacy',
      [
        'metaTitle', 'heading', 'controllerHeading', 'controllerBody', 'cookiesHeading',
        'cookiesBody', 'dataHeading', 'dataClicks', 'dataLogs', 'dataSearch', 'dataPrice', 'dataBasis',
        'leavingHeading', 'leavingBody', 'writingHeading', 'writingBody', 'adminsHeading',
        'adminsBody', 'recipientsHeading', 'recipientsBody', 'rightsHeading', 'rightsBody',
        'changesHeading', 'changesBody',
      ],
    ],
    ['Funding', ['metaTitle', 'heading', 'intro', 'noExtraCost', 'noSales', 'noPaidRanking']],
  ])('%s has exactly the contract keys, each a non-empty string', (namespace, keys) => {
    expect(keysOf(namespace).sort()).toEqual([...keys].sort());
    for (const key of keys) {
      const value = lookup(`${namespace}.${key}`);
      expect(typeof value).toBe('string');
      expect((value as string).trim().length).toBeGreaterThan(0);
    }
  });

  it('labels the footer links as the contract says', () => {
    expect(lookup('Footer.legalNotice')).toBe('Aviso legal');
    expect(lookup('Footer.privacy')).toBe('Privacidad');
    expect(lookup('Footer.funding')).toBe('Cómo nos financiamos');
    // S20.3 (AC 60, 61, 63, 64).
    expect(lookup('Footer.about')).toBe(
      'Comparamos precios para el mantenimiento de tu coche. No vendemos nada: compras en la tienda.',
    );
    expect(lookup('Footer.categoriesLabel')).toBe('Categorías');
    expect(lookup('Footer.infoLabel')).toBe('Información del sitio');
    expect(lookup('Footer.copyright')).toBe('© {year} {siteName}');
  });

  it.each(['LegalNotice', 'Privacy', 'Funding'])('%s.metaTitle takes {siteName}', (namespace) => {
    expect(lookup(`${namespace}.metaTitle`)).toContain('{siteName}');
  });

  it('takes the owner placeholders where the owner text needs them', () => {
    expect(lookup('LegalNotice.holder')).toContain('{ownerName}');
    expect(lookup('LegalNotice.nif')).toContain('{ownerNif}');
    expect(lookup('LegalNotice.address')).toContain('{ownerAddress}');
    expect(lookup('LegalNotice.email')).toContain('<email>{contactEmail}</email>');
    expect(lookup('LegalNotice.registry')).toContain('{ownerRegistry}');
    const controller = lookup('Privacy.controllerBody') as string;
    for (const placeholder of ['{ownerName}', '{ownerNif}', '{ownerAddress}']) {
      expect(controller).toContain(placeholder);
    }
    expect(controller).toContain('<email>{contactEmail}</email>');
    expect(lookup('Privacy.rightsBody')).toContain('<email>{contactEmail}</email>');
    expect(lookup('Privacy.rightsBody')).toContain('<aepd>www.aepd.es</aepd>');
  });

  it('names {ownerRegistry} in LegalNotice.registry only', () => {
    // Walks nested namespaces (Admin) too, so a leaf anywhere is checked.
    const offenders = leaves(messages)
      .filter(([key, value]) => value.includes('{ownerRegistry}') && key !== 'LegalNotice.registry')
      .map(([key]) => key);
    expect(offenders).toEqual([]);
  });

  it('keeps bold as <b> tags and never leaves a ** marker in any message', () => {
    expect(collectStrings(messages).filter((value) => value.includes('**'))).toEqual([]);
    for (const key of ['Privacy.dataClicks', 'Privacy.dataLogs', 'Privacy.dataSearch', 'Privacy.dataPrice', 'Funding.noExtraCost', 'Funding.noSales', 'Funding.noPaidRanking']) {
      expect(lookup(key)).toMatch(/^<b>[^<]+<\/b>/);
    }
  });

  it('uses only the tags b, email and aepd in the legal namespaces', () => {
    const legal = ['LegalNotice', 'Privacy', 'Funding', 'Footer', 'DemoNotice'].flatMap((namespace) =>
      collectStrings((messages as Record<string, unknown>)[namespace]),
    );
    const tags = new Set(legal.flatMap((value) => [...value.matchAll(/<\/?([a-z]+)>/g)].map((m) => m[1])));
    expect([...tags].sort()).toEqual(['aepd', 'b', 'email']);
  });
});

describe('messages/es-ES.json Admin namespace (US-2.1, D-8)', () => {
  const admin = (messages as unknown as Record<string, Record<string, Record<string, string>>>).Admin;

  // The keys the admin screens read (05-ux.md section Copy). Containment, not
  // equality: later admin stories add keys to the same namespace.
  const REQUIRED: Record<string, string[]> = {
    Meta: ['title', 'signInTitle', 'homeTitle'],
    Chrome: ['areaLabel', 'signedInAs', 'identityFallback', 'signOut', 'signingOut', 'navLabel'],
    Nav: ['home', 'feeds', 'categories', 'products', 'review', 'comingSoon'],
    SignIn: [
      'heading', 'emailLabel', 'passwordLabel', 'submit', 'submitting', 'signInRequired', 'signedOut',
      'emailRequired', 'emailInvalid', 'passwordRequired', 'errorTitle', 'invalidCredentials', 'unavailable',
      'codeLabel', 'codeHint', 'codeRequired', 'codeInvalid',
    ],
    Home: ['heading', 'emptyBody'],
    NotFound: ['heading', 'body', 'backHome'],
    Unavailable: ['heading', 'body'],
  };

  it('is its own top-level section, apart from the public namespaces', () => {
    expect(typeof admin).toBe('object');
    expect(Object.keys(messages)).toContain('Admin');
    for (const [namespace, keys] of Object.entries(REQUIRED)) {
      expect(Object.keys(admin)).toContain(namespace);
      expect(Object.keys(admin[namespace])).toEqual(expect.arrayContaining(keys));
    }
  });

  it('keeps every admin string under Admin and none among the public namespaces', () => {
    const publicKeys = leaves(Object.fromEntries(Object.entries(messages).filter(([name]) => name !== 'Admin'))).map(
      ([key]) => key,
    );
    expect(publicKeys.filter((key) => /sign.?in|sign.?out|log.?in|password/i.test(key))).toEqual([]);
  });

  it('has a non-empty string at every Admin key', () => {
    const all = leaves(admin);
    expect(all.length).toBeGreaterThan(20);
    for (const [key, value] of all) {
      expect(value.trim().length, `Admin.${key}`).toBeGreaterThan(0);
    }
  });

  it('takes {siteName} in the three page titles', () => {
    for (const key of ['title', 'signInTitle', 'homeTitle']) {
      expect(admin.Meta[key]).toContain('{siteName}');
    }
  });

  it('has the admin not-found tab title, which takes {siteName} (6B)', () => {
    expect(admin.Meta.notFoundTitle).toBe('Página no encontrada | Administración | {siteName}');
  });

  it('names the Búsquedas item in the third data lead-in of the privacy page (6A)', () => {
    const lead = (key: string) => String(lookup(key)).match(/^<b>([^<]+)<\/b>/)?.[1];
    expect([lead('Privacy.dataClicks'), lead('Privacy.dataLogs'), lead('Privacy.dataSearch')]).toEqual([
      'Clics hacia las tiendas.',
      'Registros del servidor.',
      'Búsquedas.',
    ]);
  });

  it('keeps the S4.2 screen copy in Admin.Categories, its title in Admin.Meta and the Nav keys as they were (AC 46)', () => {
    expect(admin.Meta.categoriesTitle).toContain('{siteName}');
    expect(Object.keys(admin.Categories)).toEqual(
      expect.arrayContaining([
        'heading', 'intro', 'rulePublic', 'ruleRemove', 'summary', 'feedsEmpty', 'feedHeading', 'emptyCellNote',
        'tagPending', 'tagMapped', 'tagOutside', 'selectLabel', 'assign', 'change', 'markOutside', 'removeMapped',
        'removeOutside', 'confirmBody', 'doneMapped', 'doneOutside', 'doneRemoved', 'doneUnchanged', 'productsMoved',
        'productsCleared', 'errorTargetRequired', 'errorTargetInvalid', 'refusedGone',
      ]),
    );
    expect(admin.Nav.categories).toBe('Categorías');
  });

  it('keeps the S18.1 tree screen copy in Admin.CategoryTree, its title in Admin.Meta and its entry after Categorías in Admin.Nav', () => {
    expect(admin.Meta.categoryTreeTitle).toContain('{siteName}');
    const nav = Object.keys(admin.Nav);
    expect(nav.indexOf('categoryTree')).toBe(nav.indexOf('categories') + 1);
    expect(Object.keys(admin.CategoryTree)).toEqual(
      expect.arrayContaining([
        'heading', 'ruleStructure', 'ruleAddress', 'rulePublic', 'ruleRemove', 'summary', 'groupListLabel',
        'categoryListLabel', 'emptyGroups', 'groupEmpty', 'addressLabel', 'addressValue', 'addGroupHeading',
        'groupNameLabel', 'addGroup', 'categoryNameLabel', 'addCategory', 'addCategoryFor', 'addHint', 'adding',
        'nameLabel', 'saveName', 'saveNameFor', 'moveUp', 'moveUpFor', 'moveDown', 'moveDownFor', 'moveLabel',
        'movePrompt', 'move', 'moveFor', 'remove', 'removeCategoryFor', 'removeGroupFor', 'removing',
        'errorNameNoAddress', 'errorNameTaken', 'errorNameTakenNoHolder', 'errorTargetRequired', 'doneGroupCreated',
        'doneCategoryCreated', 'doneRenamed', 'doneUnchangedName', 'doneOrder', 'doneUnchangedOrder', 'doneMovedGroup',
        'doneUnchangedGroup', 'doneRemovedCategory', 'doneRemovedGroup', 'removeRefusedTitle', 'removeReasonProducts',
        'removeReasonMappings', 'removeReasonChildren', 'removeHintResolve', 'refusedGone',
        // S18.4: the filter-set control, its answers and its rule line.
        'filterSetLabel', 'filterSetNone', 'filterSetEngineOil', 'filterSetSelectLabel', 'filterSetSave',
        'filterSetSaveFor', 'ruleFilterSet', 'doneFilterSetEngineOil', 'doneFilterSetNone', 'doneUnchangedFilterSet',
        'errorFilterSetInvalid', 'errorFilterSetNotCategory',
      ]),
    );
    // S18.4 (AC 22, 24): engine oil has no removal refusal of its own, and no copy names its address.
    expect(admin.CategoryTree).not.toHaveProperty('removeRefusedEngineOil');
    expect(JSON.stringify(admin.CategoryTree)).not.toContain('aceite-de-motor');
    // The reused strings the screen reads from Admin.Form are still there.
    expect(admin.Form).toHaveProperty('saving');
    expect(admin.Form).toHaveProperty('failedTitle');
  });

  it('pluralises the session lifetime for 1 and 8 hours', () => {
    const t = createTranslator({
      locale: 'es-ES',
      messages,
      namespace: 'Admin.SignIn',
      onError: (error) => {
        throw error;
      },
    });
    expect(t('signInRequired', { hours: 8 })).toContain('8 horas');
    expect(t('signInRequired', { hours: 1 })).toContain('1 hora.');
    expect(t('signInRequired', { hours: 1 })).not.toContain('horas');
  });

  it('writes the sign-in screen text the UX spec fixes', () => {
    expect(admin.SignIn.heading).toBe('Acceso de administración');
    expect(admin.SignIn.errorTitle).toBe('No se ha podido iniciar sesión');
    expect(admin.SignIn.signedOut).toBe('Has cerrado sesión.');
    expect(admin.Chrome.signOut).toBe('Cerrar sesión');
  });

  it('uses no ICU placeholder the pages do not pass', () => {
    // Admin.Sources (US-2.3) passes the counts, the shop name and the feed id and network its page formats.
    // S3.1 adds `count` (Sources.networksCount) and `max` (the three Form.Errors length messages).
    // S4.2 (Admin.Categories) adds the counts and their grouped text (`pending`, `pendingText`, `total`,
    // `totalText`, `countText`: four digits keep their separator, so the page passes the text too), the
    // target category's name (`target`), the feed category string (`category`) and the feed's heading (`feed`).
    // S3.7 adds `kinds` (the accepted file endings of Form.Feed.fileHint* and Form.Errors.fileWrongKind).
    const allowed = new Set([
      'siteName', 'hours', 'shops', 'feeds', 'shop', 'id', 'network', 'offers', 'offersText', 'count', 'max',
      'pending', 'pendingText', 'total', 'totalText', 'countText', 'target', 'category', 'feed', 'kinds',
      // S2.4 (Admin.Products): the cleaned search term, the page and the page count, and the product
      // title in the product page's tab title.
      'term', 'page', 'pages', 'title',
      // S3.9 (Admin.Sources feed delete): the confirmation's source line (host or file name, never the address),
      // and the counts the delete removed with their grouped text.
      'source', 'mappings', 'mappingsText', 'fitments', 'fitmentsText',
      // S18.1 (Admin.CategoryTree): the two counts of the summary, a node's name and address, its group, the
      // holder of a taken address, the old and new name of a rename and the place a reorder gave.
      'groups', 'categories', 'name', 'address', 'group', 'holder', 'from', 'to', 'position',
    ]);
    for (const [key, value] of leaves(admin)) {
      for (const match of value.matchAll(/\{([A-Za-z]+)[,}]/g)) {
        expect(allowed.has(match[1]), `Admin.${key} names {${match[1]}}`).toBe(true);
      }
    }
  });

  it('puts no recovery, sign-up or remember-me wording in any admin copy but Sources and Form (AC 1)', () => {
    // Sources and Form legitimately say "registrar" (a feed is registered); every other Admin leaf
    // (SignIn, Chrome, Meta, Nav, Home, NotFound, Categories, ...) is scanned, so a new namespace is covered by default.
    expect(signInWordingOffenders(admin)).toEqual([]);
    // The scan reads the sign-in screen itself, so it cannot go vacuous.
    expect(leaves(admin).filter(([key]) => key.startsWith('SignIn.')).length).toBeGreaterThan(5);
  });

  it('proves the wording scan: it flags an offender in any other namespace and skips Sources and Form', () => {
    const tree = {
      SignIn: { heading: 'Acceso', hint: 'Si lo has olvidado, restablece la clave' },
      Chrome: { signOut: 'Cerrar sesión', remember: 'Recuérdame en este equipo' },
      Home: { cta: 'Registrar una cuenta' },
      Sources: { add: 'Registrar un feed' },
      Form: { Feed: { title: 'Registrar feed' } },
    };
    expect(signInWordingOffenders(tree)).toEqual(['SignIn.hint', 'Chrome.remember', 'Home.cta']);
    expect(signInWordingOffenders({ Sources: tree.Sources, Form: tree.Form })).toEqual([]);
  });

  // S4.2: Admin.Categories.feedsEmpty says "Registra uno en Tiendas y feeds": it sends the admin to
  // register a feed, the same sense as Admin.Sources, and has nothing to do with sign-up. The exemption is
  // that one key and not the whole namespace (50 other keys stay scanned), and it holds only while the
  // sentence is about a feed.
  it('exempts only the feed-registration sentence of Admin.Categories, and keeps the rest of that namespace scanned', () => {
    expect(FEED_REGISTRATION_KEYS).toEqual(['Categories.feedsEmpty']);
    expect(admin.Categories.feedsEmpty).toMatch(/\bRegistra uno en Tiendas y feeds\b/);
    expect(leaves(admin).filter(([key]) => key.startsWith('Categories.')).length).toBeGreaterThan(40);

    const tree = {
      Categories: {
        feedsEmpty: 'Todavía no hay feeds. Registra uno en Tiendas y feeds.',
        heading: 'Categorías de los feeds',
        hint: 'Registra tu cuenta para guardar los cambios',
      },
    };
    expect(signInWordingOffenders(tree)).toEqual(['Categories.hint']);
    // A feed-registration sentence under another key is not exempt.
    expect(signInWordingOffenders({ Categories: { intro: 'Registra uno en Tiendas y feeds.' } })).toEqual(['Categories.intro']);
  });

  // #669: Admin.Unavailable.body says the reason is in the "registro del servidor", a server log and not a
  // sign-up. Only that phrase is left out of the scan, under that one key; the rest of the body is scanned.
  it('leaves only the server-log phrase of Admin.Unavailable.body out of the scan', () => {
    expect(SERVER_LOG_KEYS).toEqual(['Unavailable.body']);
    expect(admin.Unavailable.body).toContain(SERVER_LOG_PHRASE);
    expect(signInWordingOffenders({ Unavailable: { body: admin.Unavailable.body } })).toEqual([]);
  });

  it('still flags sign-up, recovery and remember-me wording beside the server-log phrase', () => {
    const offers = ['Registra una cuenta.', '¿Lo has olvidado?', 'Recuérdame.', 'Restablece la clave.'];
    for (const offer of offers) {
      const body = `El motivo queda en el registro del servidor. ${offer}`;
      expect(signInWordingOffenders({ Unavailable: { body } }), offer).toEqual(['Unavailable.body']);
    }
  });

  it('still flags another Admin.Unavailable key, with sign-up wording or with the server-log phrase', () => {
    expect(signInWordingOffenders({ Unavailable: { hint: 'Registra una cuenta.' } })).toEqual(['Unavailable.hint']);
    expect(signInWordingOffenders({ Unavailable: { hint: 'Mira el registro del servidor.' } })).toEqual(['Unavailable.hint']);
  });
});

/** The keys whose "registr..." is about registering a feed, the sense Sources and Form already carry. */
const FEED_REGISTRATION_KEYS = ['Categories.feedsEmpty'];

/** The keys whose "registro" is a server log: that phrase alone is taken out before the scan, the rest is scanned. */
const SERVER_LOG_KEYS = ['Unavailable.body'];
const SERVER_LOG_PHRASE = 'registro del servidor';

/** The keys of every leaf outside Sources and Form whose text offers recovery, sign-up or remember-me. */
function signInWordingOffenders(adminTree: Record<string, unknown>): string[] {
  const scanned = Object.fromEntries(Object.entries(adminTree).filter(([name]) => name !== 'Sources' && name !== 'Form'));
  return leaves(scanned)
    .filter(([key]) => !FEED_REGISTRATION_KEYS.includes(key))
    .map(([key, value]) => [key, SERVER_LOG_KEYS.includes(key) ? value.replace(SERVER_LOG_PHRASE, '') : value] as const)
    .filter(([, value]) => /olvid|registr|recuérd|recuerd|restablec/i.test(value))
    .map(([key]) => key);
}

describe('messages/es-ES.json Theme namespace (#398)', () => {
  const theme = (messages as unknown as Record<string, Record<string, string>>).Theme;

  it('has exactly one string, the switch name, because the icon switch shows no other word', () => {
    expect(Object.keys(theme ?? {})).toEqual(['toggleLabel']);
  });

  it('names the switch Tema oscuro, a fixed name that takes no placeholder and no tag', () => {
    expect(lookup('Theme.toggleLabel')).toBe('Tema oscuro');
    expect(lookup('Theme.toggleLabel')).not.toMatch(/[{}<>]/);
  });
});

// S19.7 (AC 62; 02-ux § 6, story § Copy): the Compare namespace holds exactly these keys, worded as the spec gives
// them, its plurals real and its placeholders the ones the copy builder passes.
describe('messages/es-ES.json Compare namespace (S19.7, AC 62)', () => {
  const COMPARE: [string, string][] = [
    ['tickLabel', 'Comparar'],
    ['tickLabelOn', 'En comparación'],
    ['tickLabelFull', 'Máximo 3'],
    ['tickName', 'Comparar {title}'],
    ['tickNameOn', 'En comparación: {title}'],
    ['tickNameFull', 'Máximo 3 productos en comparación. Para añadir {title}, quita otro antes'],
    ['trayName', 'Productos para comparar'],
    ['trayOne', 'Elige otro para comparar'],
    ['trayCount', '{count} de 3'],
    ['trayOffList', '{count} fuera de esta lista'],
    ['trayJoin', '{first} · {second}'],
    ['traySlotRemove', 'Quitar {title} de la comparación'],
    ['trayOpen', 'Comparar'],
    ['trayOpenName', 'Comparar {count, plural, one {# producto} other {# productos}}'],
    ['trayStatus', '{count} de 3 productos en comparación'],
    ['viewTitle', 'Cara a cara'],
    ['viewName', 'Cara a cara: comparación de {count, plural, one {# producto} other {# productos}}'],
    ['viewCount', '{count, plural, one {# producto} other {# productos}} · IVA incl.'],
    ['viewClose', 'Cerrar'],
    ['viewCloseName', 'Cerrar la comparación'],
    ['viewTableName', 'Comparación de productos'],
    ['viewCornerHead', 'Característica'],
    ['viewGo', 'Ir'],
    ['viewGoName', 'Ir a {shop}'],
    ['viewRemove', 'Quitar'],
    ['viewRemoveName', 'Quitar {title} de la comparación'],
    ['viewRemoved', 'Quitado: {title}. Quedan {count} productos.'],
    ['viewShopFilterNote', 'La comparación usa los precios de todas las tiendas, aunque tengas un filtro de tienda.'],
    ['viewNote', 'Precios con IVA incluido, tal como los viste en la lista. Si compras tras pulsar un enlace, la tienda puede pagarnos una comisión. A ti no te cuesta nada más.'],
    ['lineBestPrice', 'Mejor precio'],
    ['linePerLitre', 'Precio / litro'],
    ['lineShops', 'Tiendas'],
    ['lineViscosity', 'Viscosidad'],
    ['lineAcea', 'ACEA'],
    ['lineType', 'Tipo'],
    ['lineApprovals', 'Homologaciones'],
    ['valueAtShop', 'en {shop}'],
    ['valueAcea', '{tokens}'],
    ['valueApprovalsCount', '{count, plural, one {# homologación} other {# homologaciones}}'],
    ['valueMissing', 'Sin dato'],
    ['winPrice', 'Más barato'],
    ['winPerLitre', 'Más barato por litro'],
    ['winShops', 'Con más tiendas'],
    ['winApprovals', 'Con más homologaciones'],
  ];

  it('holds exactly these keys, so an added or dropped one is a decision made here', () => {
    expect(Object.keys((messages as Record<string, object>).Compare).sort()).toEqual(COMPARE.map(([key]) => key).sort());
  });

  it.each(COMPARE)('writes Compare.%s as the spec gives it', (key, text) => {
    expect(lookup(`Compare.${key}`)).toBe(text);
  });

  it('reads its plurals in the one and the other branch', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Compare' });
    expect(t('trayOpenName', { count: 2 })).toBe('Comparar 2 productos');
    expect(t('viewCount', { count: 3 })).toBe('3 productos · IVA incl.');
    expect(t('viewName', { count: 2 })).toBe('Cara a cara: comparación de 2 productos');
    expect(t('valueApprovalsCount', { count: 1 })).toBe('1 homologación');
    expect(t('valueApprovalsCount', { count: 5 })).toBe('5 homologaciones');
  });

  it('starts every accessible name with its visible words (02-ux § 6)', () => {
    const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Compare' });
    expect(t('tickName', { title: 'X' }).startsWith(t('tickLabel'))).toBe(true);
    expect(t('tickNameOn', { title: 'X' }).startsWith(t('tickLabelOn'))).toBe(true);
    expect(t('tickNameFull', { title: 'X' }).startsWith(t('tickLabelFull'))).toBe(true);
    expect(t('trayOpenName', { count: 2 }).startsWith(t('trayOpen'))).toBe(true);
    expect(t('viewName', { count: 2 }).startsWith(t('viewTitle'))).toBe(true);
    expect(t('viewGoName', { shop: 'Uno' }).startsWith(t('viewGo'))).toBe(true);
    expect(t('viewCloseName').startsWith(t('viewClose'))).toBe(true);
  });

  it('says no shipping, delivery, stock, rating, review or discount, and names no site', () => {
    const text = COMPARE.map(([, value]) => value).join(' | ');
    expect(text).not.toMatch(/env[ií]o|entrega|stock|existencias|valoraci|opini|reseña|descuento|oferta|\{siteName\}/i);
  });
});
