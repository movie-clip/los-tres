import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { REASON_KEY, reasonLabels, type ProductsTranslate } from '@/components/admin/product-reason-labels';
import { NOT_PUBLIC_REASONS } from '@/server/visibility';

import messages from '../../messages/es-ES.json';

// AC 27, D-8: the admin screens hold no user-facing string of their own. Visible
// text comes from the Admin namespace of messages/es-ES.json. A text scan, so it
// needs neither a build nor a browser; the e2e checks the rendered copy.

const root = process.cwd();
const ADMIN_DIRS = ['src/app/admin', 'src/components/admin'];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** The admin component and page files, with comments removed. */
function adminSources(): { file: string; code: string }[] {
  return ADMIN_DIRS.flatMap((dir) => walk(path.join(root, dir)))
    .filter((full) => /\.tsx$/.test(full))
    .map((full) => ({
      file: path.relative(root, full).split(path.sep).join('/'),
      code: readFileSync(full, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(/\r?\n/)
        .map((line) => line.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
        .join('\n'),
    }));
}

const LETTERS = /[A-Za-zÁÉÍÓÚÜáéíóúüñÑ]{2,}/;

describe('the admin screens use no inline strings (AC 27)', () => {
  it('finds the admin files it scans, so the rules below are not vacuous', () => {
    const files = adminSources().map(({ file }) => file);
    expect(files).toEqual(
      expect.arrayContaining([
        'src/app/admin/acceso/page.tsx',
        'src/app/admin/acceso/SignInForm.tsx',
        'src/app/admin/(shell)/page.tsx',
        'src/components/admin/AdminHeader.tsx',
      ]),
    );
  });

  it('has no words between JSX tags', () => {
    const found = adminSources().flatMap(({ file, code }) =>
      [...code.matchAll(/<\/?[A-Za-z][\w.]*(?:\s[^<>]*)?>([^<>{}]+)</g)]
        .map((match) => match[1].trim())
        // Type arguments such as Promise<Record<...>> are not JSX.
        .filter((text) => LETTERS.test(text) && !/[;=)(]|=>|\bextends\b/.test(text))
        .map((text) => `${file}: ${text}`),
    );
    expect(found).toEqual([]);
  });

  it('has no literal text in the attributes a screen reader or browser shows', () => {
    const attribute = /\b(aria-label|aria-description|title|alt|placeholder|label|heading|body|message|text)=("([^"{}]*)"|'([^'{}]*)')/g;
    const found = adminSources().flatMap(({ file, code }) =>
      [...code.matchAll(attribute)]
        .filter((match) => LETTERS.test(match[3] ?? match[4] ?? ''))
        .map((match) => `${file}: ${match[0]}`),
    );
    expect(found).toEqual([]);
  });

  it('has no quoted Spanish sentence or accented word outside a message call', () => {
    const found = adminSources().flatMap(({ file, code }) =>
      [...code.matchAll(/(["'`])([^"'`\n]*[áéíóúñÁÉÍÓÚÑ¿¡][^"'`\n]*)\1/g)].map((match) => `${file}: ${match[2]}`),
    );
    expect(found).toEqual([]);
  });

  it('reads every visible string through next-intl, never from a local constant table', () => {
    const found = adminSources()
      .filter(({ file }) => /\/page\.tsx$|layout\.tsx$/.test(file))
      .filter(({ code }) => /return\s*\(?\s*</.test(code) && !/getTranslations/.test(code))
      .map(({ file }) => file);
    expect(found).toEqual([]);
  });
});

describe('the page language (AC 27)', () => {
  it('declares Spanish on the root element every admin page shares', () => {
    const layout = readFileSync(path.join(root, 'src/app/layout.tsx'), 'utf8');
    expect(layout).toMatch(/<html[^>]*\blang=/);
    const request = readFileSync(path.join(root, 'src/i18n/request.ts'), 'utf8');
    expect(request).toMatch(/es-ES/);
  });

  it('renders no public header or footer on an admin page (the root layout is bare)', () => {
    const layout = readFileSync(path.join(root, 'src/app/layout.tsx'), 'utf8');
    expect(layout).not.toMatch(/SiteHeader|SiteFooter|PublicChrome/);
    for (const { file, code } of adminSources()) {
      expect(code, file).not.toMatch(/SiteHeader|SiteFooter|PublicChrome/);
    }
  });
});

// S3.1, AC 40 and 39 (D-6): no text on the page says or implies that approving a registered
// feed makes its offers appear. S3.1 alone does not publish a real feed (the importer reads
// canonical columns only, S3.5; since S4.2 an admin also maps categories on /admin/categorias,
// but a mapping gives a category and nothing else, see the Admin.Categories describe below), so
// a line that promised it would be false. The scan covers the whole Admin.Sources block, which
// is where the S2.3 result lines live, and Admin.Form, where the S3.1 forms add copy.

function leaves(node: unknown, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]];
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) => leaves(value, prefix ? `${prefix}.${key}` : key));
  }
  return [];
}

/** A phrase that says offers are, or will be, shown: "se muestran", "aparecen", "ya están en el sitio", "visibles". */
const SHOWS_OFFERS =
  /\b(?:se\s+muestra(?:n)?|se\s+mostrar[aá]n?|aparece(?:n)?|aparecer[aá]n?|se\s+ve(?:n)?|se\s+ver[aá]n?|ya\s+est[aá]n?\s+en\s+el\s+sitio|visibles?|publicad[oa]s?|se\s+publica(?:n)?)\b/i;
/** The same phrases in a negative or lapsing sentence ("ya no se muestran", "dejarán de mostrarse"), which are true. */
const NEGATED =
  /\b(?:no|nunca|ya\s+no)\s+(?:se\s+)?(?:muestra(?:n)?|mostrar[aá]n?|aparece(?:n)?|ve(?:n)?)\b|\bdejar[aá]n?\s+de\s+(?:mostrarse|aparecer|verse)\b/gi;
/** A condition: the sentence says when an offer is shown, not that approval shows it. */
const CONDITIONAL = /\b(?:solo|únicamente|si|aunque|sin)\b/i;

/** Sentences of `text` that claim, or imply, that offers appear and are not negated or conditional. */
function offerPromises(text: string): string[] {
  return text
    .split(/(?<=[.:;!?])\s+/)
    .map((sentence) => sentence.replace(NEGATED, ''))
    .filter((sentence) => SHOWS_OFFERS.test(sentence) && !CONDITIONAL.test(sentence));
}

/**
 * The owner's own line for `product_no_text` (US-7.7 AC 30, ruling D-18) says the product has no "texto que mostrar":
 * a noun phrase naming what is missing, not a step that shows anything. It is the one phrase the word pins of the
 * product screens let through, and only that line may hold it (pinned in the reason-line describe below).
 */
const RULED_PHRASE = /\btexto que mostrar\b/i;
const unruled = (text: string): string => text.replace(new RegExp(RULED_PHRASE.source, 'gi'), 'texto');

describe('no copy promises that approval publishes offers (AC 40, D-6)', () => {
  const block = [...leaves(messages.Admin.Sources, 'Sources'), ...leaves(messages.Admin.Form, 'Form')];

  it('scans the whole Admin.Sources and Admin.Form blocks, so the rule is not vacuous', () => {
    expect(block.length).toBeGreaterThan(80);
    expect(block.map(([key]) => key)).toEqual(
      expect.arrayContaining(['Sources.doneFeedApproved', 'Sources.intro', 'Sources.noticeFeedCreated', 'Form.Feed.warningBody']),
    );
  });

  it('finds no sentence that says approval shows offers, in any key', () => {
    const found = block.flatMap(([key, value]) => offerPromises(value).map((sentence) => `${key}: ${sentence}`));
    expect(found).toEqual([]);
  });

  it('is shown to fail on the line the S2.3 page used to say, and on other promises', () => {
    for (const promise of [
      'Feed aprobado: sus ofertas ya se muestran.',
      'Feed aprobado. Sus ofertas aparecen en el sitio.',
      'Al aprobarlo, las ofertas serán visibles.',
      'Tienda aprobada: ya están en el sitio.',
    ]) {
      expect(offerPromises(promise), promise).not.toEqual([]);
    }
  });

  it('lets the true lines through: negated, lapsing and conditional ones', () => {
    for (const fine of [
      'Tienda desactivada: sus ofertas ya no se muestran.',
      'Sus ofertas dejarán de mostrarse en el sitio al instante.',
      'Una oferta solo se muestra en el sitio si su tienda y su feed están aprobados.',
      'La tienda no está aprobada: sus ofertas no se muestran en el sitio, aunque tenga feeds aprobados.',
    ]) {
      expect(offerPromises(fine), fine).toEqual([]);
    }
  });

  it('says what the S2.3 approval line now says, and keeps the intro sentence that a new feed starts unapproved', () => {
    const copy = messages.Admin.Sources;
    expect(copy.doneFeedApproved).toBe('Feed aprobado. Las próximas importaciones lo tendrán en cuenta.');
    expect(copy.doneFeedApproved).not.toMatch(/oferta/i);
    expect(copy.intro).toContain('Un feed nuevo empieza sin aprobar');
    expect(copy.doneFeedApprovedPaused).not.toMatch(/ofertas ya se muestran/);
  });

  // #385: the intro states the necessary conditions of the one public rule (visibility.ts) and the note states a
  // present fact, so a later reword of either must fail a test. Whole values, as written in the UX spec.
  it('pins the whole intro: the conditions of the public rule, the collected exception and the new-feed sentence (#385)', () => {
    expect(messages.Admin.Sources.intro).toBe(
      'Una oferta solo se muestra en el sitio si su tienda y su feed están aprobados, su producto tiene categoría, la oferta y el producto no están ocultos y su feed la traía en la última importación. Las ofertas de un feed recopilado solo se muestran en el sitio local. Un feed nuevo empieza sin aprobar y no se importa hasta que lo apruebes.',
    );
  });

  it('pins the whole note of an approved shop with no approved feed, and that it names no time (#385, AC 6)', () => {
    const note = messages.Admin.Sources.shopNoteNoApprovedFeed;
    expect(note).toBe('Ningún feed aprobado: las ofertas de esta tienda no se muestran en el sitio.');

    // JavaScript's \b is ASCII: after "ú" it needs a following word character, so /\baún\b/ never matches "aún no".
    // Letter-aware edges instead, and the same pattern is shown to match the note this one replaced.
    const TIME_WORD = /(?<![\p{L}])(?:aún|todavía|ya|pronto)(?![\p{L}])/iu;
    expect(TIME_WORD.test('Ningún feed aprobado: la tienda aún no tiene ofertas en el sitio.')).toBe(true);
    expect(note).not.toMatch(TIME_WORD);
  });

  it('keeps the S3.1 notices free of any value: no name, slug or address placeholder', () => {
    for (const key of [
      'noticeNetworkCreated',
      'noticeNetworkSaved',
      'noticeShopCreated',
      'noticeShopSaved',
      'noticeFeedCreated',
      'noticeFeedSaved',
      'noticeFeedUnapproved',
    ] as const) {
      expect(messages.Admin.Sources[key], key).not.toMatch(/[{}]|https?:/);
    }
  });
});

// S4.2, AC 47 and 46: no text on the category screen says or implies that mapping a category, or
// approving a feed, makes products appear. The only sentence about visibility is a necessary
// condition ("únicamente si ... aprobados, no está oculto y tiene categoría"), and the removal and
// "not approved" lines are negative, so the same scan as for Sources applies to every Admin.Categories key.
describe('no copy on the category screen promises that a mapping publishes (AC 47)', () => {
  const block = leaves(messages.Admin.Categories, 'Categories');

  it('scans the whole Admin.Categories block and its page title, so the rule is not vacuous', () => {
    expect(block.length).toBeGreaterThan(40);
    expect(block.map(([key]) => key)).toEqual(
      expect.arrayContaining(['Categories.rulePublic', 'Categories.ruleRemove', 'Categories.doneMapped', 'Categories.confirmBody']),
    );
  });

  it('finds no sentence that says a mapping or an approval shows products, in any key', () => {
    const found = [...block, ['Meta.categoriesTitle', messages.Admin.Meta.categoriesTitle] as [string, string]].flatMap(([key, value]) =>
      offerPromises(value).map((sentence) => `${key}: ${sentence}`),
    );
    expect(found).toEqual([]);
  });

  it('is shown to fail on promises about mapping and about approving a feed', () => {
    for (const promise of [
      'Guardado: los productos de esta categoría ya se muestran en el sitio.',
      'Al asignar la categoría, los productos aparecen en la tienda.',
      'Con la categoría asignada, los productos serán visibles.',
      'Feed aprobado: sus productos se publican.',
    ]) {
      expect(offerPromises(promise), promise).not.toEqual([]);
    }
  });

  it('keeps the one true statement about visibility: it needs the feed and shop approved, not hidden and a category', () => {
    const copy = messages.Admin.Categories;
    expect(copy.rulePublic).toContain('no aprueba ningún feed ni ninguna tienda');
    expect(copy.rulePublic).toContain('únicamente si su feed y su tienda están aprobados, no está oculto y tiene categoría');
    expect(copy.ruleRemove).toContain('dejan de mostrarse en el sitio al instante');
  });

  it('says in no key that a saved mapping is public, and the result lines state only what changed', () => {
    const results = ['doneMapped', 'doneOutside', 'doneRemoved', 'doneUnchanged', 'productsMoved', 'productsCleared'] as const;
    for (const key of results) {
      expect(messages.Admin.Categories[key], key).not.toMatch(/p[úu]blic|visible|aparec/i);
    }
    // "no se muestra en el sitio" appears only after a clearing, which is true and negative.
    expect(messages.Admin.Categories.productsCleared).toContain('no se muestra');
  });

  it('keeps the notice that a not-approved feed shows nothing, true wherever it is said', () => {
    expect(messages.Admin.Categories.feedNoteNotApproved).toContain('no se muestran en el sitio aunque tengan categoría');
  });
});

// S18.1 (03-ux § Copy): the tree screen says a saved change makes nothing public. The rules state a condition
// ("solo ... mientras"), the creation lines say the opposite as a fact (the address answers "Página no encontrada"),
// so the same scan as for Sources and Categories applies to every Admin.CategoryTree key and the tab title.
describe('no copy on the tree screen promises that a saved change publishes (S18.1)', () => {
  const block = leaves(messages.Admin.CategoryTree, 'CategoryTree');
  // S18.4 (03-ux § Copy, D-7): a filter-set change does change what a category's public pages show, from the next
  // visit, and these three lines say so on purpose. They publish no product: the scan below names them, and only them.
  const FILTER_SET_EFFECT = ['CategoryTree.ruleFilterSet', 'CategoryTree.doneFilterSetEngineOil', 'CategoryTree.doneFilterSetNone'];

  it('scans the whole Admin.CategoryTree block, so the rule is not vacuous', () => {
    expect(block.length).toBeGreaterThan(50);
    expect(block.map(([key]) => key)).toEqual(
      expect.arrayContaining(['CategoryTree.rulePublic', 'CategoryTree.doneGroupCreated', 'CategoryTree.doneMovedGroup']),
    );
  });

  it('finds no sentence that says a create, rename, move or reorder shows anything, in any key', () => {
    const effect = block.filter(([key]) => FILTER_SET_EFFECT.includes(key));
    expect(effect.map(([key]) => key).sort()).toEqual([...FILTER_SET_EFFECT].sort());
    for (const [key, value] of effect) {
      expect(offerPromises(value).length, key).toBeGreaterThan(0);
      expect(value, key).toMatch(/desde la siguiente visita/);
      expect(value, key).not.toMatch(/se publica|publicad|aparec/i);
    }
    const found = [...block.filter(([key]) => !FILTER_SET_EFFECT.includes(key)), ['Meta.categoryTreeTitle', messages.Admin.Meta.categoryTreeTitle] as [string, string]].flatMap(
      ([key, value]) => offerPromises(value).map((sentence) => `${key}: ${sentence}`),
    );
    expect(found).toEqual([]);
  });

  it('says in no result line that the saved node is public or visible, and states only what changed', () => {
    const results = block.filter(([key]) => /^CategoryTree\.done/.test(key));
    // S18.1's ten, and S18.4's two saved lines and its unchanged line.
    expect(results.length).toBe(13);
    for (const [key, value] of results) {
      expect(value, key).not.toMatch(/p[úu]blic|visible|aparec|se publica/i);
    }
    expect(messages.Admin.CategoryTree.doneGroupCreated).toContain('su dirección da «Página no encontrada»');
  });
});

// S2.4, AC 59, 58, 61 and 63: no text on the product screens says or implies that unhiding, or
// anything else the admin does there, makes a product or an offer appear. Unhiding gives back the
// chance to be shown; whether the site shows it now is a separate fact, "En el sitio ahora", read
// from the server. The same scan as for Sources and Categories covers every Admin.Products key and
// the two product tab titles.
describe('no copy on the product screens promises that unhiding publishes (AC 59)', () => {
  const block = leaves(messages.Admin.Products, 'Products');
  const titles: [string, string][] = [
    ['Meta.productsTitle', messages.Admin.Meta.productsTitle],
    ['Meta.productTitle', messages.Admin.Meta.productTitle],
  ];

  it('scans the whole Admin.Products block and the two tab titles, so the rule is not vacuous', () => {
    expect(block.length).toBeGreaterThan(55);
    expect(block.map(([key]) => key)).toEqual(
      expect.arrayContaining([
        'Products.intro',
        'Products.publicNowLabel',
        'Products.emptyPastLast',
        'Products.Detail.unhideProduct',
        'Products.Detail.doneProductUnhidden',
        'Products.Detail.doneOfferUnhidden',
        'Products.Detail.offersIntro',
      ]),
    );
    expect(titles.map(([, value]) => value).join(' ')).toContain('{title}');
  });

  it('finds no sentence that says an unhide or a hide shows anything, in any key', () => {
    const found = [...block, ...titles].flatMap(([key, value]) =>
      offerPromises(value).map((sentence) => `${key}: ${sentence}`),
    );
    expect(found).toEqual([]);
  });

  it('is shown to fail on the promises an unhide line could make', () => {
    for (const promise of [
      'Guardado: el producto ahora aparece en el sitio.',
      'Al dejar de ocultarlo, el producto se muestra.',
      'Guardado: la oferta ya es visible.',
      'Producto publicado: los visitantes lo verán.',
      'Guardado: el producto ya está en el sitio.',
    ]) {
      expect(offerPromises(promise), promise).not.toEqual([]);
    }
  });

  it('lets the true lines through: the hide, the definition of "en el sitio ahora" and the empty lists', () => {
    for (const fine of [
      'Ocultar un producto o una oferta lo quita del sitio al instante.',
      'Aquí están todos los productos, se muestren o no en el sitio.',
      'No hay ningún producto oculto. Cuando ocultes uno, lo verás aquí.',
      'Guardado: el producto ya no está oculto.',
    ]) {
      expect(offerPromises(fine), fine).toEqual([]);
    }
  });

  it('says in no unhide line that anything appears or is visible, and states only what was saved', () => {
    const unhide = [
      messages.Admin.Products.Detail.unhideProduct,
      messages.Admin.Products.Detail.unhideOffer,
      messages.Admin.Products.Detail.unhideOfferName,
      messages.Admin.Products.Detail.doneProductUnhidden,
      messages.Admin.Products.Detail.doneOfferUnhidden,
    ];
    for (const line of unhide) expect(line).not.toMatch(/p[úu]blic|visible|aparec|muestr|ver[aá]n?\b/i);
    expect(messages.Admin.Products.Detail.doneProductUnhidden).toBe('Guardado: el producto ya no está oculto.');
    expect(messages.Admin.Products.Detail.doneOfferUnhidden).toBe('Guardado: la oferta ya no está oculta.');
  });

  it('names the two facts with different words: the hide is "oculto", the site now is "En el sitio ahora"', () => {
    const copy = messages.Admin.Products;
    expect(copy.publicNowLabel).toBe('En el sitio ahora:');
    expect(copy.tagHidden).toBe('Oculto');
    expect(copy.tagNotHidden).toBe('No oculto');
    expect(copy.tagOfferHidden).toBe('Oculta');
    expect(copy.tagOfferNotHidden).toBe('No oculta');
    // "Visible" and "público" never appear on these screens (the second fact is always "En el sitio ahora").
    expect(block.filter(([, value]) => /\bvisibles?\b|\bp[úu]blic[oa]s?\b/i.test(value))).toEqual([]);
  });

  it('keeps the button names to "Ocultar" and "Dejar de ocultar" (AC 63)', () => {
    const detail = messages.Admin.Products.Detail;
    for (const name of [detail.hideProduct, detail.hideOffer, detail.hideOfferName]) expect(name).toMatch(/^Ocultar\b/);
    for (const name of [detail.unhideProduct, detail.unhideOffer, detail.unhideOfferName]) {
      expect(name).toMatch(/^Dejar de ocultar\b/);
    }
    expect(block.filter(([, value]) => /\b(mostrar|publicar|aprobar|eliminar|borrar)\b/i.test(unruled(value)))).toEqual([]);
  });

  it('puts no id, slug, term or shop in a result or an error line (AC 61)', () => {
    const detail = messages.Admin.Products.Detail;
    for (const line of [
      detail.doneProductHidden,
      detail.doneProductUnhidden,
      detail.doneOfferHidden,
      detail.doneOfferUnhidden,
      detail.errorTitle,
      detail.errorProductBody,
      detail.errorOfferBody,
      detail.goneProductBody,
      detail.goneOfferBody,
    ]) {
      expect(line).not.toMatch(/[{}]/);
    }
  });
});

// US-2.5 (T-2.5.3b), ACs 8, 30 to 33 and 5: the 18 reason lines (17, and S7.7's product_no_text) of Admin.Products. Each code has its own line
// (one key per code, no key left over), the lines pass the S2.4 pins that scan the whole block (the "promises"
// describe above reads them because they are keys of Admin.Products), and a line never holds a value, an address
// or a promise. The wording is the owner's; these tests pin its rules, not its sentences.
describe('the not-public reason lines of the product screens (US-2.5, AC 30 to 33)', () => {
  const copy = messages.Admin.Products as Record<string, unknown>;
  const reasonKeys = Object.keys(copy).filter((key) => /^reason[A-Z]/.test(key) && key !== 'reasonLabel');
  const lineOf = (code: (typeof NOT_PUBLIC_REASONS)[number]): string => copy[REASON_KEY[code]] as string;
  const lines = NOT_PUBLIC_REASONS.map((code) => [code, lineOf(code)] as const);
  const translator = createTranslator({
    locale: 'es-ES',
    messages,
    namespace: 'Admin.Products',
  } as never) as unknown as ProductsTranslate;

  it('gives every code its own line: one key per code, all different, and no reason key without a code (AC 30)', () => {
    expect(Object.keys(REASON_KEY).sort()).toEqual([...NOT_PUBLIC_REASONS].sort());
    const keys = NOT_PUBLIC_REASONS.map((code) => REASON_KEY[code]);
    expect(new Set(keys).size).toBe(NOT_PUBLIC_REASONS.length);
    expect([...keys].sort()).toEqual([...reasonKeys].sort());
    for (const [code, line] of lines) {
      expect(typeof line, code).toBe('string');
      expect(line.trim(), code).not.toBe('');
    }
    expect(new Set(lines.map(([, line]) => line)).size).toBe(NOT_PUBLIC_REASONS.length);
    expect(messages.Admin.Products.reasonLabel).toMatch(/:$/);
  });

  it('builds the finished text of every code through the real translator, as the two pages do (AC 30)', () => {
    const built = reasonLabels(translator);
    expect(Object.keys(built).sort()).toEqual([...NOT_PUBLIC_REASONS].sort());
    for (const [code, line] of lines) expect(built[code], code).toBe(line);
  });

  it('is scanned by the existing Admin.Products pins: the block holds every reason key (AC 31)', () => {
    const block = leaves(messages.Admin.Products, 'Products').map(([key]) => key);
    for (const key of [...reasonKeys, 'reasonLabel']) expect(block, key).toContain(`Products.${key}`);
    expect(reasonKeys).toHaveLength(NOT_PUBLIC_REASONS.length);
    for (const [code, line] of lines) {
      expect(offerPromises(line), code).toEqual([]);
      expect(line, code).not.toMatch(/\bvisibles?\b|\bp[úu]blic[oa]s?\b/i);
      expect(unruled(line), code).not.toMatch(/\b(mostrar|publicar|aprobar|eliminar|borrar)\b/i);
    }
  });

  it('lets the ruled phrase "texto que mostrar" through on the product_no_text line alone (US-7.7 AC 30, D-18)', () => {
    expect(lines.filter(([, line]) => RULED_PHRASE.test(line)).map(([code]) => code)).toEqual(['product_no_text']);
    expect(leaves(messages.Admin, 'Admin').filter(([, value]) => RULED_PHRASE.test(value)).map(([key]) => key)).toEqual([
      'Admin.Products.reasonProductNoText',
    ]);
    // Non-vacuity: without the exemption the word pins would catch that line.
    expect(lineOf('product_no_text')).toMatch(/\bmostrar\b/);
    expect(unruled(lineOf('product_no_text'))).not.toMatch(/\bmostrar\w*/i);
  });

  it('lets the "only on the local site" lines through only because they are conditional (non-vacuity of AC 31)', () => {
    const conditional = lines.filter(([, line]) => SHOWS_OFFERS.test(line));
    expect(conditional.map(([code]) => code).sort()).toEqual(['offer_collected', 'offers_collected', 'product_collected']);
    for (const [code, line] of conditional) {
      expect(offerPromises(line), code).toEqual([]);
      expect(offerPromises(line.replace(/\bSolo\b/g, 'Se muestra y')), code).not.toEqual([]);
    }
  });

  it('says no step makes the item appear: no future or promise verb on any line (AC 32)', () => {
    for (const [code, line] of lines) {
      expect(unruled(line), code).not.toMatch(/\b(aparec\w*|publicar\w*|mostrar\w*|ver[aá]n?|quedar\w*|volver\w*|saldr\w*|ser[aá]n? visible\w*)\b/i);
    }
  });

  it('holds no placeholder, number, address, file name, table or column: the cause is a name, the text fixed (AC 33)', () => {
    for (const [code, line] of lines) {
      expect(line, code).not.toMatch(/[{}]/);
      expect(line, code).not.toMatch(/\d/);
      expect(line, code).not.toMatch(/[/\\]/);
      expect(line, code).not.toMatch(/https?:|www\.|\.(?:csv|xml|gz)\b/i);
      expect(line, code).not.toMatch(/\b(?:offers|products|feeds|shops)\.\w+|\b\w+_(?:id|at)\b|is_\w+|\bisHidden\b|\binReview\b|\bisRemoved\b/);
    }
  });

  it('follows the label "Motivo:": lower case at the start, whole sentences, and says where the cause is changed (AC 8, D-7)', () => {
    for (const [code, line] of lines) {
      expect(line[0], code).toBe(line[0].toLowerCase());
      expect(line, code).toMatch(/[.»]$/);
    }
    const nav = messages.Admin.Nav;
    const detail = messages.Admin.Products.Detail;
    expect(lineOf('offer_shop_not_approved')).toContain(nav.feeds);
    expect(lineOf('offer_feed_not_approved')).toContain(nav.feeds);
    expect(lineOf('offers_shop_not_approved')).toContain(nav.feeds);
    expect(lineOf('offers_feed_not_approved')).toContain(nav.feeds);
    expect(lineOf('product_no_category')).toContain(nav.categories);
    // A hidden item says which of the two existing buttons undoes it.
    expect(lineOf('offer_hidden')).toContain(detail.unhideOffer);
    expect(lineOf('offers_hidden')).toContain(detail.unhideOffer);
    expect(lineOf('product_hidden')).toContain(detail.unhideProduct);
    // The general line names both places the admin can look, so it never reads as a dead end.
    expect(lineOf('unknown')).toContain(nav.feeds);
    expect(lineOf('unknown')).toContain(nav.categories);
  });
});

// US-3.9 (T3.9.3), ACs 46 and 47: the 17 keys the feed delete adds to Admin.Sources. All visible text comes from the
// message file (the inline-string scans above read every admin file, the three the delete changed and the one it
// adds included), none promises that anything appears on the public site, none holds an address, and the words for
// delete and for disable name their own action only. The wording is the owner's; these pin the rules, not the sentences.
const DELETE_KEYS = [
  'feedDelete',
  'feedDeleteName',
  'feedDeleteDisableFirst',
  'feedDeleteDemoNote',
  'confirmDeleteFeedTitle',
  'confirmDeleteFeedBody',
  'confirmDeleteFeedBodyFile',
  'confirmDeleteFeedYes',
  'feedDeleting',
  'doneFeedDeleted',
  'deleteRefusedTitle',
  'deleteRefusedApproved',
  'deleteRefusedDemo',
  'deleteRefusedClicks',
  'deleteGone',
  'deleteFailedTitle',
  'deleteFailedBody',
] as const;

describe('the feed delete copy (S3.9, AC 46, 47)', () => {
  const sources = messages.Admin.Sources as Record<string, unknown>;
  const deleteLines = DELETE_KEYS.map((key) => [key, sources[key]] as const);
  const otherLines = leaves(messages.Admin.Sources, 'Sources').filter(
    ([key]) => !(DELETE_KEYS as readonly string[]).includes(key.replace(/^Sources\./, '')),
  );

  it('has the 17 keys, each a non-empty string, under Admin.Sources', () => {
    expect(new Set(DELETE_KEYS).size).toBe(17);
    for (const [key, value] of deleteLines) {
      expect(typeof value, key).toBe('string');
      expect((value as string).trim(), key).not.toBe('');
    }
  });

  it('has none of them in any namespace but Admin, so no public page can read one (AC 46)', () => {
    const outside = Object.entries(messages)
      .filter(([namespace]) => namespace !== 'Admin')
      .flatMap(([namespace, node]) => leaves(node, namespace));
    const named = outside.filter(([path]) => (DELETE_KEYS as readonly string[]).includes(path.split('.').pop() ?? ''));
    expect(outside.length).toBeGreaterThan(100);
    expect(named).toEqual([]);
    // And none inside Admin but Sources: the keys of another admin screen are not the delete's.
    const elsewhereInAdmin = Object.entries(messages.Admin)
      .filter(([namespace]) => namespace !== 'Sources')
      .flatMap(([namespace, node]) => leaves(node, `Admin.${namespace}`))
      .filter(([path]) => (DELETE_KEYS as readonly string[]).includes(path.split('.').pop() ?? ''));
    expect(elsewhereInAdmin).toEqual([]);
  });

  it('is read by the inline-string scans: the three changed files and the new one are among the admin files they walk (AC 46)', () => {
    expect(adminSources().map(({ file }) => file)).toEqual(
      expect.arrayContaining([
        'src/components/admin/SourceRow.tsx',
        'src/components/admin/ShopGroup.tsx',
        'src/components/admin/SourcesList.tsx',
        'src/components/admin/FeedDeleteResultLine.tsx',
        'src/app/admin/(shell)/tiendas/page.tsx',
      ]),
    );
  });

  it('says in no delete line that anything appears, is published or is visible on the site (AC 47)', () => {
    for (const [key, value] of deleteLines) {
      expect(offerPromises(value as string), key).toEqual([]);
      expect(value, key).not.toMatch(/p[úu]blic|visible|aparec|muestr|ver[aá]n?\b|sitio/i);
    }
  });

  it('uses "eliminar" for the delete only: no other Admin.Sources line says delete, remove or borrar (AC 47)', () => {
    expect(otherLines.length).toBeGreaterThan(60);
    expect(otherLines.filter(([, value]) => /elimin|borr|suprim/i.test(value))).toEqual([]);
    // The delete lines that are not about deleting say "desactivar" only to tell the admin to disable first.
    const mentioningDisable = deleteLines.filter(([, value]) => /desact[ií]v/i.test(value as string)).map(([key]) => key);
    expect(mentioningDisable.sort()).toEqual(['deleteRefusedApproved', 'deleteRefusedClicks', 'feedDeleteDisableFirst']);
  });

  it('never says that disabling a feed deletes it: no disable line says delete, and the disable-first lines say to disable, not that it is deleted', () => {
    for (const key of ['feedDisable', 'feedDisableName', 'confirmFeedTitle', 'confirmFeedBody', 'confirmFeedYes', 'feedDisabling', 'doneFeedDisabled', 'errorFeedBody'] as const) {
      expect(messages.Admin.Sources[key], key).not.toMatch(/elimin|borr/i);
    }
    expect(messages.Admin.Sources.feedDeleteDisableFirst).toMatch(/^Para eliminar este feed, desactívalo primero\.$/);
    expect(messages.Admin.Sources.deleteRefusedApproved).toMatch(/^Está aprobado\. Desactívalo primero/);
  });

  it('holds no address, host, key or other value of a feed: only the ids, the shop, the source line and the counts are placeholders (AC 35)', () => {
    const ALLOWED = new Set(['id', 'shop', 'source', 'offers', 'offersText', 'mappings', 'mappingsText', 'fitments', 'fitmentsText']);
    for (const [key, value] of deleteLines) {
      const names = [...(value as string).matchAll(/\{\s*(\w+)\s*[,}]/g)].map((match) => match[1]);
      expect(names.filter((name) => !ALLOWED.has(name)), key).toEqual([]);
      expect(value, key).not.toMatch(/https?:|www\.|:\/\/|\.(?:csv|xml|gz)\b|url|apikey|token/i);
    }
    // The shop appears in the names only, and the address nowhere: the source line is built by the page from the host or file name.
    expect(messages.Admin.Sources.doneFeedDeleted).not.toMatch(/\{shop\}|\{source\}/);
    for (const key of ['deleteGone', 'deleteFailedTitle', 'deleteFailedBody', 'deleteRefusedTitle', 'deleteRefusedApproved', 'deleteRefusedDemo', 'deleteRefusedClicks'] as const) {
      expect(messages.Admin.Sources[key], key).not.toMatch(/[{}]/);
    }
  });

  it('names the feed in its control and its confirmation, begins its accessible name with the visible text, and says it cannot be undone (AC 23, 25, 26)', () => {
    const copy = messages.Admin.Sources;
    expect(copy.feedDeleteName.startsWith(copy.feedDelete)).toBe(true);
    expect(copy.feedDeleteName).toMatch(/\{id\}.*\{shop\}/);
    expect(copy.confirmDeleteFeedTitle).toMatch(/\{id\}.*\{shop\}/);
    for (const body of [copy.confirmDeleteFeedBody, copy.confirmDeleteFeedBodyFile]) {
      expect(body).toMatch(/^\{source\} · /);
      expect(body).toContain('No se puede deshacer.');
      expect(body).toContain('Los productos no se modifican');
    }
  });

  it('the file variant says the file is not deleted and the address variant never mentions a file (AC 37)', () => {
    const copy = messages.Admin.Sources;
    expect(copy.confirmDeleteFeedBodyFile).toContain('el archivo no se borra');
    expect(copy.confirmDeleteFeedBody).not.toMatch(/archivo/i);
  });

  it('the result line counts each of the three kinds of row, with its own singular (AC 27)', () => {
    const line = messages.Admin.Sources.doneFeedDeleted;
    for (const [one, other] of [
      ['oferta', 'ofertas'],
      ['asignación de categoría', 'asignaciones de categoría'],
      ['registro de compatibilidad con vehículos', 'registros de compatibilidad con vehículos'],
    ]) {
      expect(line).toMatch(new RegExp(`one \\{\\{\\w+\\} ${one}\\}`));
      expect(line).toMatch(new RegExp(`other \\{\\{\\w+\\} ${other}\\}`));
    }
    expect(line).not.toMatch(/\{shop\}/);
  });
});
