import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import {
  APPROVALS_VISIBLE,
  ProductAttributes,
  type ProductAttributeRow,
  type ProductAttributesProps,
} from '@/components/ProductAttributes';
import { OIL_TYPES } from '@/server/category-attributes';

import messages from '../../messages/es-ES.json';

// S15.3 (US-15.3) ACs 36 to 38 and 40 on the rendered card, in each state of 06-ux § States. The component
// takes finished display strings and draws them (the page decides which rows exist, and the reader decides
// the category); this renders it with `renderToStaticMarkup`, the way product-components.test.ts does. The
// copy is read from messages/es-ES.json, never retyped. No database, no browser. Values are invented.

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' });
// Since S19.13 the page reads only the approvals label; the other rows are any finished label the page gives.
const LABELS = { viscosity: 'Viscosidad SAE', volume: 'Volumen', acea: 'Norma ACEA', oilType: 'Tipo de aceite' } as const;
const label = (key: 'viscosity' | 'volume' | 'acea' | 'oilType' | 'approvals') =>
  key === 'approvals' ? t('attributeLabel.approvals') : LABELS[key];

const items = (n: number, prefix = 'Homologación demo') => Array.from({ length: n }, (_, index) => `${prefix} ${index + 1}`);

function approvals(list: string[]): ProductAttributeRow {
  const hidden = list.length - APPROVALS_VISIBLE;
  return {
    key: 'approvals',
    kind: 'list',
    label: label('approvals'),
    items: list,
    moreLabel: hidden > 0 ? t('approvalsMore', { count: hidden }) : null,
    fewerLabel: t('approvalsFewer'),
  };
}

const VISCOSITY: ProductAttributeRow = { key: 'viscosity', kind: 'value', label: label('viscosity'), value: '10W-40' };
const VOLUME: ProductAttributeRow = { key: 'volume', kind: 'value', label: label('volume'), value: '1,5\u00a0L' };
const ACEA: ProductAttributeRow = { key: 'acea', kind: 'tokens', label: label('acea'), tokens: ['A3/B4', 'C2'] };
const OIL_TYPE: ProductAttributeRow = { key: 'oilType', kind: 'value', label: label('oilType'), value: t('oilType.semi-synthetic') };

function card(rows: ProductAttributeRow[], props: Partial<ProductAttributesProps> = {}): string {
  return renderToStaticMarkup(createElement(ProductAttributes, { rows, ...props }));
}

/** The text of every element the card draws as a row term, in order. */
const terms = (html: string) => [...html.matchAll(/<dt\b[^>]*>(.*?)<\/dt>/g)].map((match) => match[1]);
/** The tags' text with the markup removed. */
const textOf = (html: string) => html.replace(/<[^>]+>/g, '');
const countOf = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

describe('ProductAttributes: all five present (AC 36, 38)', () => {
  const html = card([VISCOSITY, VOLUME, ACEA, OIL_TYPE, approvals(['VW 504 00', 'VW 507 00', 'MB-Freigabe 229.51'])]);

  it('draws one headless description list of five rows in the order given: no section, no heading (S19.13)', () => {
    expect(countOf(html, /data-testid="product-attributes"/g)).toBe(1);
    expect(html).toMatch(/^<dl\b[^>]*data-testid="product-attributes"/);
    expect(html).not.toMatch(/<section\b|<h[1-6]\b/);
    expect(countOf(html, /<dl\b/g)).toBe(1);
    expect(countOf(html, /data-testid="product-attribute"/g)).toBe(5);
    expect(terms(html)).toEqual(['Viscosidad SAE', 'Volumen', 'Norma ACEA', 'Tipo de aceite', 'Homologaciones']);
  });

  it('draws each value as held: 10W-40, 1,5 L, A3/B4, C2 and the Spanish word of the oil family', () => {
    const text = textOf(html);
    expect(text).toContain('10W-40');
    expect(text).toContain('1,5\u00a0L');
    expect(text).toContain('A3/B4, C2');
    expect(text).toContain('Semisintético');
    for (const item of ['VW 504 00', 'VW 507 00', 'MB-Freigabe 229.51']) expect(text).toContain(item);
  });

  it('draws the labels it is given, the approvals one the message file\'s', () => {
    expect(terms(html).at(-1)).toBe(messages.Product.attributeLabel.approvals);
  });

  it('draws the approvals as a list of plain items inside the row, with no control for three items', () => {
    expect(countOf(html, /<li\b/g)).toBe(3);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('product-attributes-more');
  });

  it('ships no script, no inline style and no raw-markup escape hatch', () => {
    expect(html).not.toMatch(/<script|style=|dangerouslySetInnerHTML/);
  });
});

describe('ProductAttributes: some present, the rest absent (AC 37)', () => {
  it('draws only the rows it is given, in the order given, with no dash, placeholder or empty value', () => {
    const html = card([VISCOSITY, approvals(['VW 504 00'])]);
    expect(terms(html)).toEqual(['Viscosidad SAE', 'Homologaciones']);
    expect(countOf(html, /data-testid="product-attribute"/g)).toBe(2);
    const text = textOf(html);
    for (const absent of ['Volumen', 'Norma ACEA', 'Tipo de aceite']) expect(text).not.toContain(absent);
    expect(text).not.toMatch(/—|–|sin datos|N\/A/i);
    expect(html).not.toMatch(/<dd\b[^>]*><\/dd>/);
  });

  it.each<[string, ProductAttributeRow]>([
    ['viscosity', VISCOSITY],
    ['volume', VOLUME],
    ['acea', ACEA],
    ['oil type', OIL_TYPE],
    ['approvals', approvals(['VW 504 00'])],
  ])('a product holding only %s draws exactly that one row', (_name, row) => {
    const html = card([row]);
    expect(countOf(html, /data-testid="product-attribute"/g)).toBe(1);
    expect(terms(html)).toEqual([row.label]);
  });
});

describe('ProductAttributes: ACEA tokens (AC 38, 06-ux States)', () => {
  const TWELVE = ['A1/B1', 'A3/B3', 'A3/B4', 'A5/B5', 'A7/B7', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'];
  const html = card([{ key: 'acea', kind: 'tokens', label: label('acea'), tokens: TWELVE }]);

  it('joins the tokens with a comma and one space, in the order given', () => {
    expect(textOf(html)).toContain(TWELVE.join(', '));
  });

  it('puts each token in its own unbreakable span with its comma, so a line never ends inside one', () => {
    const spans = [...html.matchAll(/<span><span[^>]*>([^<]*)<\/span>/g)].map((match) => match[1]);
    expect(spans).toEqual(TWELVE.map((token, index) => (index < TWELVE.length - 1 ? `${token},` : token)));
  });

  it('draws one token with no comma and no stray space', () => {
    const one = card([{ key: 'acea', kind: 'tokens', label: label('acea'), tokens: ['C5'] }]);
    expect(textOf(one)).toContain('C5');
    expect(textOf(one)).not.toContain('C5,');
    expect(one).toMatch(/>C5<\/span><\/span><\/dd>/);
  });
});

describe('ProductAttributes: the approvals list and its control (AC 36; 06-ux States)', () => {
  it.each([1, 7, 8])('%i approvals: all drawn, no control', (n) => {
    const html = card([approvals(items(n))]);
    expect(countOf(html, /<li\b/g)).toBe(n);
    expect(html).not.toContain('<details');
  });

  it('exactly 8 approvals draw no control even when a stray label is offered with them', () => {
    const row = { ...approvals(items(8)), moreLabel: 'Mostrar 0 más' } as ProductAttributeRow;
    expect(card([row])).not.toContain('<details');
  });

  // S17.3 (D-21, DL-13): one list, then a closed summary-only native details after it. The items after the
  // eighth are in the same list, in order, each marked `data-extra` (hidden by CSS while the control is closed), so
  // DOM order equals visual order and the control is the last element, open or closed.
  it('9 approvals: one list of 9, the ninth marked extra, then one closed native details holding only its summary', () => {
    const html = card([approvals(items(9))]);
    expect(countOf(html, /<li\b/g)).toBe(9);
    expect(countOf(html, /<ul\b/g)).toBe(1);
    expect(countOf(html, /<details\b/g)).toBe(1);
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain('data-testid="product-attributes-more"');
    expect(html).toContain('data-testid="product-attributes-toggle"');
    const [shown, rest] = html.split('<details');
    const lis = shown.match(/<li\b[^>]*>[^<]*<\/li>/g) ?? [];
    expect(lis).toHaveLength(9);
    expect(lis.slice(0, 8).some((li) => li.includes('data-extra=""'))).toBe(false);
    expect(lis[8]).toContain('data-extra=""');
    expect(lis[8]).toContain('Homologación demo 9');
    expect(shown.indexOf('Homologación demo 8')).toBeLessThan(shown.indexOf('Homologación demo 9'));
    expect(countOf(rest, /<li\b/g)).toBe(0);
    expect(rest).toMatch(/^[^>]*><summary\b[\s\S]*<\/summary><\/details><\/dd>/);
    expect(rest).toContain('>Mostrar 1 más</span>');
  });

  it('20 approvals: 8 drawn, 12 marked extra in the same list, and the control after it names the number behind it, with both labels in the summary', () => {
    const html = card([approvals(items(20))]);
    const [shown, rest] = html.split('<details');
    expect(countOf(shown, /<li\b/g)).toBe(20);
    expect(countOf(shown, /data-extra=""/g)).toBe(12);
    expect(countOf(rest, /<li\b/g)).toBe(0);
    expect(rest).toContain(`>${t('approvalsMore', { count: 12 })}</span>`);
    expect(rest).toContain('>Mostrar 12 más</span>');
    expect(rest).toContain(`>${messages.Product.approvalsFewer}</span>`);
    expect(rest).toContain('>Mostrar menos</span>');
    expect(rest).toMatch(/<summary\b[^>]*data-testid="product-attributes-toggle"/);
  });

  it('keeps the control in the first HTML as a native details, with no script to open it', () => {
    const html = card([approvals(items(12))]);
    expect(html).toMatch(/<details\b[^>]*><summary\b/);
    expect(html).not.toMatch(/<script|onclick| hidden=/i);
  });

  it('uses no control when the page gives no label, whatever the length', () => {
    const row = { ...approvals(items(12)), moreLabel: null } as ProductAttributeRow;
    const html = card([row]);
    expect(countOf(html, /<li\b/g)).toBe(12);
    expect(html).not.toContain('<details');
  });
});

describe('ProductAttributes: values are text, never markup (AC 38)', () => {
  const HOSTILE = '<b>VW</b> 504 00';

  it('shows an approvals item holding markup characters as the literal characters', () => {
    const html = card([approvals([HOSTILE, 'A & B'])]);
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('</b>');
    expect(html).toContain('&lt;b&gt;VW&lt;/b&gt; 504 00');
    expect(html).toContain('A &amp; B');
    // The browser's reading of the text is the written characters.
    const text = textOf(html).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    expect(text).toContain(HOSTILE);
  });

  it('does the same for an item that sits behind the control', () => {
    const html = card([approvals([...items(8), '<script>x()</script>'])]);
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;x()&lt;/script&gt;');
  });

  it('does the same for a label, a single value and an identifier', () => {
    const html = card([
      { key: 'viscosity', kind: 'value', label: '<i>L</i>', value: '<u>V</u>' },
      { key: 'ean', kind: 'mono', label: 'EAN', value: '<s>1</s>' },
    ]);
    expect(html).not.toMatch(/<i>|<u>|<s>/);
    expect(html).toContain('&lt;i&gt;L&lt;/i&gt;');
    expect(html).toContain('&lt;u&gt;V&lt;/u&gt;');
    expect(html).toContain('&lt;s&gt;1&lt;/s&gt;');
  });
});

describe('the card\'s copy comes from the message file (AC 36)', () => {
  it('holds the approvals label, no card heading, the control labels and a word for every stored oil family (S19.13)', () => {
    expect(messages.Product.attributeLabel.approvals).toBe('Homologaciones');
    // The Características card and its four row labels are retired: the four are tags now (S19.13 AC 14).
    expect(Object.keys(messages.Product.attributeLabel)).toEqual(['approvals']);
    expect('attributesHeading' in messages.Product).toBe(false);
    expect(messages.Product.approvalsMore).toBe('Mostrar {count} más');
    expect(messages.Product.approvalsFewer).toBe('Mostrar menos');
    // Keyed by the stored family value: the page asks for `oilType.<stored value>`.
    expect(Object.keys(messages.Product.oilType).sort()).toEqual([...OIL_TYPES].sort());
    expect(OIL_TYPES.map((family) => t(`oilType.${family}`))).toEqual(['Sintético', 'Semisintético', 'Mineral']);
  });

  it('writes no Spanish label or word inline in the component source', () => {
    const source = readFileSync(path.resolve(import.meta.dirname, '../../src/components/ProductAttributes.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    for (const word of ['Características', 'Viscosidad', 'Volumen', 'Homologaciones', 'Sintético', 'Semisintético', 'Mineral', 'Mostrar']) {
      expect(source).not.toContain(word);
    }
  });
});

// S17.3 (US-17.3) ACs 43 to 45, 06-design D7: the approvals control is one summary-only native details AFTER the
// whole list, so "Mostrar menos" is the last element of the Homologaciones list when open, the markup is one and
// the same open or closed (the browser toggles an attribute), and no script is involved. The CSS that hides the
// extras while closed is read as text, as the other stylesheet pins of this folder do.
describe('ProductAttributes: the approvals control comes after the list (S17.3 AC 43 to 45)', () => {
  const dd = (html: string) => /<dd\b[^>]*>([\s\S]*)<\/dd>/.exec(html)?.[1] ?? '';

  it.each([9, 12, 20])('%i approvals: the dd is the list of every item and then the control, which is its last element (AC 43)', (n) => {
    const inner = dd(card([approvals(items(n))]));
    expect(inner).toMatch(/^<ul\b[\s\S]*<\/ul><details\b[\s\S]*<\/details>$/);
    // The control follows the last approval and no item follows the control.
    expect(inner.indexOf(`Homologación demo ${n}`)).toBeLessThan(inner.indexOf('<details'));
    expect(inner.slice(inner.indexOf('</details>') + '</details>'.length)).toBe('');
    // "Mostrar menos" (the open label) sits in the control, so after the last approval.
    expect(inner.indexOf('Mostrar menos')).toBeGreaterThan(inner.indexOf(`Homologación demo ${n}`));
  });

  it('puts the control between no two items: the items are contiguous in one list (AC 43)', () => {
    const inner = dd(card([approvals(items(15))]));
    const list = /<ul\b[\s\S]*?<\/ul>/.exec(inner)?.[0] ?? '';
    expect(countOf(list, /<li\b/g)).toBe(15);
    expect(list).not.toMatch(/<details|<summary/);
  });

  it('is a native details holding only its summary, with the two labels and a hidden chevron, no other focusable (AC 44)', () => {
    const control = /<details\b[\s\S]*?<\/details>/.exec(card([approvals(items(12))]))?.[0] ?? '';
    expect(control).toMatch(/^<details\b[^>]*><summary\b[^>]*>[\s\S]*<\/summary><\/details>$/);
    expect(countOf(control, /<summary\b/g)).toBe(1);
    expect(control).not.toMatch(/<(a|button|input|ul|li|p)\b|tabindex|onclick|<script/);
    expect(control).toContain('aria-hidden="true"');
    // The closed markup carries no `open`: the closed state is the first HTML.
    expect(control).not.toMatch(/^<details[^>]*\bopen\b/);
  });

  it('draws the same markup whatever the open state, since only the browser toggles it: the list is every item, closed or not (AC 44)', () => {
    const html = card([approvals(items(12))]);
    const opened = html.replace('<details', '<details open=""');
    expect(countOf(opened, /<li\b/g)).toBe(countOf(html, /<li\b/g));
    expect(countOf(opened, /<li\b/g)).toBe(12);
    expect(opened.indexOf('Mostrar menos')).toBeGreaterThan(opened.indexOf('Homologación demo 12'));
  });

  it('marks exactly the items after the eighth with the hook the stylesheet hides while closed, from APPROVALS_VISIBLE (AC 43)', () => {
    for (const n of [9, 12, 30]) {
      const lis = card([approvals(items(n))]).match(/<li\b[^>]*>/g) ?? [];
      expect(lis).toHaveLength(n);
      lis.forEach((li, index) => {
        expect(li.includes('data-extra=""'), `${n} items, item ${index + 1}`).toBe(index >= APPROVALS_VISIBLE);
      });
    }
  });

  it('draws the plain list, with no hook and no control, for 8 or fewer, as before (AC 43)', () => {
    const html = card([approvals(items(8))]);
    expect(html).not.toMatch(/data-extra|<details|<summary/);
    expect(dd(html)).toMatch(/^<ul\b[\s\S]*<\/ul>$/);
  });

  const css = (file: string) => readFileSync(path.resolve(import.meta.dirname, '../../src/components', file), 'utf8').replace(/\r\n/g, '\n');

  it('hides the extras only while the control is closed, by one rule on the control\'s state and the hook, never by position (AC 43)', () => {
    const rules = css('ProductAttributes.module.css');
    expect(rules).toMatch(/\.listValue:has\(> \.more:not\(\[open\]\)\) \[data-extra\] \{\s*display: none;\s*\}/);
    expect(rules).not.toMatch(/nth-child|nth-of-type|:nth-/);
    // The hidden state is `display: none`, so the extras are not read either; no `visibility`, no `hidden` attribute.
    expect(rules).not.toMatch(/\[data-extra\][^{]*\{[^}]*(?:visibility|opacity|height)/);
  });

  it('composes the control\'s look from the Vehicle list, which still names each of the five classes and is not restyled (AC 45)', () => {
    const own = css('ProductAttributes.module.css');
    const vehicle = css('VehicleList.module.css');
    for (const name of ['more', 'summary', 'moreLabel', 'fewerLabel', 'chevron']) {
      expect(own, name).toContain(`composes: ${name} from './VehicleList.module.css';`);
      expect(vehicle, name).toMatch(new RegExp(`\\.${name}\\b`));
    }
    // The vehicle list's own open and closed swap is still the stylesheet's, so its markup needs nothing new.
    expect(vehicle).toMatch(/\.more\[open\] \.moreLabel/);
    expect(vehicle).toMatch(/\.more:not\(\[open\]\) \.fewerLabel/);
  });

  // CR-1 (12-ux-review S-1, D-15): a wrapped line never starts with the separator. The dot ends the item before it,
  // glued to its last word by a no-break space, and is drawn but not read; the last item shown carries none, also
  // while the control is closed and the extras are not drawn.
  it('ends every item but the last with the dot, glued to it, so no line starts with a dot (CR-1)', () => {
    const rules = css('ProductAttributes.module.css');
    expect(rules).not.toMatch(/\.item\s*\+\s*\.item::before/);
    expect(rules).not.toMatch(/::before\s*\{[^}]*·/);
    expect(rules).toMatch(/\.item:not\(:last-child\)::after \{[^}]*content: '\\00a0·' \/ '';/);
  });

  it('drops the dot after the last item shown while the control is closed, by the hook and never by position (CR-1)', () => {
    const rules = css('ProductAttributes.module.css');
    expect(rules).toMatch(/\.listValue:has\(> \.more:not\(\[open\]\)\) \.item:has\(\+ \[data-extra\]\)::after \{\s*content: none;\s*\}/);
  });
});

// S19.13 (AC 12): the card's two new kinds of fact, an identifier and "Desde".
describe('ProductAttributes: the identifier and the "Desde" facts (S19.13)', () => {
  it('draws an identifier in a value of its own kind, apart from a plain value', () => {
    const html = card([
      { key: 'viscosity', kind: 'value', label: 'V', value: '5W-30' },
      { key: 'partNumber', kind: 'mono', label: 'Referencia', value: 'REF-1' },
    ]);
    const [plain, mono] = [...html.matchAll(/<dd\b([^>]*)>([^<]*)<\/dd>/g)];
    expect(mono[2]).toBe('REF-1');
    expect(mono[1]).not.toBe(plain[1]);
  });

  it('draws the "Desde" value as the element the page gives, with its price mark inside', () => {
    const value = createElement('strong', null, '11,49 €');
    const html = card([{ key: 'from', kind: 'from', label: 'Desde', value: createElement(Fragment, null, value, ' en Tienda 1') }]);
    expect(terms(html)).toEqual(['Desde']);
    expect(html).toMatch(/<dd\b[^>]*><strong>11,49 €<\/strong> en Tienda 1<\/dd>/);
  });
});
