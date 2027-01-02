import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CategoryEmpty } from '@/components/CategoryEmpty';
import { GENERIC_ILLUSTRATION } from '@/components/CategoryIllustration';
import { HomeDepartments, type HomeDepartment } from '@/components/HomeDepartments';
import {
  HomeOilChange,
  type HomeOilChangeCard,
  type HomeOilChangeOfferCard,
  type HomeOilChangeProps,
} from '@/components/HomeOilChange';
import { revealInRow } from '@/components/HomeOilChangeReveal';
import { SearchForm, type SearchFormProps } from '@/components/SearchForm';

// The home components take finished strings and hrefs only. S19.3 F4 and F6: the department cards
// (one, several, a head-only group, the generic drawing on every card) and the hero search box.

const department = (n: number, overrides: Partial<HomeDepartment> = {}): HomeDepartment => ({
  key: `grupo-${n}`,
  href: `/categoria/grupo-${n}`,
  name: `Grupo ${n}`,
  count: n === 1 ? '1 producto' : `${n} productos`,
  chipsLabel: `Categorías de Grupo ${n}`,
  chips: [1, 2].map((c) => ({ key: `cat-${n}-${c}`, href: `/categoria/cat-${n}-${c}`, name: `Categoría ${n}.${c}` })),
  ...overrides,
});

const renderDepartments = (departments: HomeDepartment[]) =>
  renderToStaticMarkup(createElement(HomeDepartments, { labelledBy: 'cabecera', departments }));

const count = (html: string, needle: string) => html.split(needle).length - 1;
const cards = (html: string) => [...html.matchAll(/<li [^>]*data-testid="home-department"[^>]*>[\s\S]*?(?=<li [^>]*data-testid="home-department"|<\/ul>$)/g)].map(([whole]) => whole);

describe('HomeDepartments (S19.3 F4)', () => {
  it('is one list named by the heading it is given, one card per department, in the order given', () => {
    const html = renderDepartments([department(3), department(1), department(2)]);
    expect(html).toMatch(/^<ul [^>]*aria-labelledby="cabecera"[^>]*data-testid="home-catalogue"|^<ul [^>]*data-testid="home-catalogue"[^>]*aria-labelledby="cabecera"/);
    expect(count(html, 'data-testid="home-department"')).toBe(3);
    const positions = ['Grupo 3', 'Grupo 1', 'Grupo 2'].map((name) => html.indexOf(`>${name}</h3>`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('makes the head one link holding the name as an h3 and the count beside it, never inside the heading', () => {
    const html = renderDepartments([department(7)]);
    const head = /<a [^>]*data-testid="home-department-link"[^>]*>([\s\S]*?)<\/a>/.exec(html);
    expect(head?.[0]).toMatch(/href="\/categoria\/grupo-7"/);
    expect(head?.[1]).toMatch(/<h3[^>]*>Grupo 7<\/h3>/);
    expect(head?.[1]).toMatch(/<\/h3><span [^>]*data-testid="home-department-count"[^>]*>7 productos<\/span>/);
    expect(count(html, 'data-testid="home-department-link"')).toBe(1);
  });

  it('lists the chips under the head, named after the department, each a link in the order given', () => {
    const html = renderDepartments([department(4)]);
    expect(html).toMatch(/<ul [^>]*aria-label="Categorías de Grupo 4"/);
    const chips = [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*data-testid="home-department-chip"[^>]*>([^<]*)</g)].map(([, href, name]) => [href, name]);
    expect(chips).toEqual([
      ['/categoria/cat-4-1', 'Categoría 4.1'],
      ['/categoria/cat-4-2', 'Categoría 4.2'],
    ]);
    expect(html.indexOf('home-department-chip')).toBeGreaterThan(html.indexOf('</a>'));
  });

  it('draws a department with no category as its head alone: no chip list, no empty box', () => {
    const html = renderDepartments([department(2), department(5, { chips: [] })]);
    const [, headOnly] = cards(html);
    expect(headOnly).toContain('>Grupo 5</h3>');
    expect(headOnly).not.toContain('home-department-chip');
    expect(headOnly).not.toContain('aria-label=');
    expect(count(html, '<ul')).toBe(2);
  });

  it('draws the generic drawing, hidden from the tree, on every card, even for a group addressed like an oil category (AC 29)', () => {
    const html = renderDepartments([
      department(1, { key: 'aceite-de-motor', href: '/categoria/aceite-de-motor', name: 'Aceite de motor' }),
      department(2, { key: 'filtros-de-aire', href: '/categoria/filtros-de-aire', name: 'Filtros de aire' }),
    ]);
    expect(count(html, 'data-illustration="generic"')).toBe(2);
    expect(count(html, 'data-illustration=')).toBe(2);
    expect(html).toMatch(/aria-hidden="true"[^>]*><svg[^>]*data-illustration="generic"/);
    expect(GENERIC_ILLUSTRATION).toBe('generic');
  });
});

const search = (props: Partial<SearchFormProps> = {}) =>
  renderToStaticMarkup(
    createElement(SearchForm, {
      variant: 'hero',
      action: '/buscar',
      formLabel: 'Buscar',
      fieldLabel: 'Buscar un producto',
      button: 'Buscar',
      hint: 'Por nombre, referencia o EAN',
      value: null,
      ...props,
    }),
  );

describe('SearchForm, hero presentation (the home form)', () => {
  it('is a GET search form to /buscar with an input named q', () => {
    const html = search();
    expect(html).toMatch(/<form [^>]*role="search"/);
    expect(html).toMatch(/<form [^>]*method="get"/);
    expect(html).toMatch(/<form [^>]*action="\/buscar"/);
    expect(html).toMatch(/<form [^>]*data-testid="home-search"/);
    expect(html).toMatch(/<input [^>]*name="q"/);
    expect(html).toMatch(/<input [^>]*type="search"/);
    expect(html).toMatch(/<input [^>]*maxLength="100"/i);
    expect(html).toMatch(/<button [^>]*type="submit"[^>]*>Buscar</);
  });

  it('ties the visible label to the input', () => {
    const html = search();
    const forId = html.match(/<label [^>]*for="([^"]+)"/)?.[1];
    expect(forId).toBeTruthy();
    expect(html).toMatch(new RegExp(`<input [^>]*id="${forId}"`));
    expect(html).toContain('>Buscar un producto<');
  });

  it('renders the input with no value, so a typed query is never echoed', () => {
    const html = search({ value: 'filtro' });
    const input = html.match(/<input [^>]*>/)?.[0] ?? '';
    expect(input).not.toMatch(/\svalue=/);
  });

  it('shows the placeholder it is given on the field, never as its name (S19.3 AC 16)', () => {
    const html = search({ placeholder: 'aceite 5W-30, filtro…' });
    const input = html.match(/<input [^>]*type="search"[^>]*>/)?.[0] ?? '';
    expect(input).toContain('placeholder="aceite 5W-30, filtro…"');
    expect(input).not.toContain('aria-label=');
  });

  it('draws the magnifier as one empty decorative span before the field, and no other mark (S19.3 ACs 16, 19)', () => {
    const html = search();
    const row = html.slice(0, html.indexOf('<input type="search"'));
    expect(row.match(/<span [^>]*aria-hidden="true"[^>]*><\/span>/g)).toHaveLength(1);
    expect(html).not.toMatch(/<svg|<img/);
  });

  it('draws no "/" key hint and no live results (S19.3 AC 18)', () => {
    const text = search().replace(/<[^>]+>/g, ' ');
    expect(text).not.toContain('/');
    expect(search()).not.toMatch(/<kbd|role="listbox"|aria-autocomplete/);
  });

  it('carries the selected car as one hidden field only when one is given (AC 14)', () => {
    expect(search()).not.toMatch(/name="coche"/);
    const html = search({ car: 'seat-leon-iii-2012-2020-1-6-tdi-105cv' });
    expect(html.match(/<input type="hidden" name="coche" value="seat-leon-iii-2012-2020-1-6-tdi-105cv"\/>/g)).toHaveLength(1);
  });

  it('renders the hint and ties it to the input, and renders no status note', () => {
    const html = search();
    const describedBy = html.match(/<input [^>]*aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toMatch(new RegExp(`<p [^>]*id="${describedBy}"[^>]*>Por nombre, referencia o EAN<`));
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('home-search-notice');
  });
});

describe('SearchForm, page, header and bar presentations', () => {
  it('echoes the cleaned term in the page presentation only', () => {
    const page = search({ variant: 'page', value: 'filtro de aceite' });
    expect(page).toMatch(/<input [^>]*value="filtro de aceite"/);
    expect(page).toMatch(/<form [^>]*data-testid="search-form"/);
    for (const variant of ['header', 'bar'] as const) {
      expect(search({ variant, value: 'filtro', hint: null }), variant).not.toMatch(/<input [^>]*value=/);
    }
  });

  it.each([
    ['header', 'header-search'],
    ['bar', 'header-bar-search'],
  ] as const)('gives the %s field an accessible name and no visible label or hint', (variant, testId) => {
    const html = search({ variant, hint: null });
    expect(html).not.toContain('<label');
    expect(html).toMatch(/<input [^>]*aria-label="Buscar un producto"/);
    expect(html).not.toContain('aria-describedby');
    expect(html).toMatch(new RegExp(`<form [^>]*data-testid="${testId}"`));
  });

  it('keeps ids per presentation so the forms can share one document', () => {
    const ids = (html: string) => html.match(/<input [^>]*id="([^"]+)"/)?.[1];
    expect(new Set(['hero', 'page', 'header', 'bar'].map((variant) => ids(search({ variant: variant as SearchFormProps['variant'] }))))).toHaveProperty('size', 4);
  });

  it('draws the magnifier first in the hero and header boxes, and none in the page form or the bar (S19.3 D7, S20.3)', () => {
    for (const variant of ['hero', 'header'] as const) {
      const html = search({ variant, hint: null });
      expect(html.match(/aria-hidden="true"/g), variant).toHaveLength(1);
      expect(html, variant).toMatch(/<div [^>]*><span [^>]*aria-hidden="true"><\/span><input /);
    }
    for (const variant of ['page', 'bar'] as const) expect(search({ variant }), variant).not.toContain('aria-hidden');
  });

  it('asks for the focus in the bar alone, so no page load moves it (S20.3)', () => {
    expect(search({ variant: 'bar', hint: null })).toMatch(/<input [^>]*autofocus/i);
    for (const variant of ['hero', 'page', 'header'] as const) expect(search({ variant }), variant).not.toMatch(/autofocus/i);
  });

  it('marks the forms that own the page search, and not the header\'s two forms', () => {
    expect(search({ variant: 'hero' })).toContain('data-search-page');
    expect(search({ variant: 'page' })).toContain('data-search-page');
    expect(search({ variant: 'header', hint: null })).not.toContain('data-search-page');
    expect(search({ variant: 'bar', hint: null })).not.toContain('data-search-page');
  });
});

describe('CategoryEmpty on the home page', () => {
  it('renders the heading and body and no link when homeLabel is omitted', () => {
    const html = renderToStaticMarkup(
      createElement(CategoryEmpty, { heading: 'Estamos preparando', body: 'Vuelve pronto.' }),
    );
    expect(html).toContain('data-testid="category-empty"');
    expect(html).toContain('Estamos preparando');
    expect(html).toContain('Vuelve pronto.');
    expect(html).not.toContain('<a');
    // S20.8 T7 (AC 17, 35): no drawing, no children, the same markup as before.
    expect(html.replace(/ class="[^"]*"/g, '')).toBe(
      '<section data-testid="category-empty"><h2>Estamos preparando</h2><p>Vuelve pronto.</p></section>',
    );
  });

  it('still renders the link when homeLabel is given', () => {
    const html = renderToStaticMarkup(
      createElement(CategoryEmpty, { heading: 'h', body: 'b', homeLabel: 'Volver' }),
    );
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Volver</);
  });
});

// S19.8 target 9: the oil-change block, finished strings in. The page builds the hrefs and the money text.
const offerCard = (n: number, overrides: Partial<HomeOilChangeOfferCard> = {}): HomeOilChangeCard => ({
  state: 'offer',
  key: `part-${n}`,
  partName: `Pieza ${n}`,
  illustration: 'filtros-de-aire',
  product: { href: `/producto/p-${n}?coche=seat-x`, title: `Producto ${n}` },
  volume: null,
  shop: { href: `/go/${n}`, accessibleName: `Pieza ${n}: ${n},00 € en Tienda ${n}`, price: `${n},00 €`, shopAt: `en Tienda ${n}` },
  ...overrides,
});
const emptyCard = (n: number, link: boolean): HomeOilChangeCard => ({
  state: 'empty',
  key: `part-${n}`,
  partName: `Pieza ${n}`,
  illustration: 'filtros-de-combustible',
  line: 'Sin producto compatible',
  link: link ? { href: `/categoria/c-${n}?coche=seat-x`, label: 'Ver la categoría', accessibleName: `Ver la categoría: Pieza ${n}` } : null,
});
const oilChange = (props: Partial<HomeOilChangeProps> = {}) =>
  renderToStaticMarkup(
    createElement(HomeOilChange, {
      heading: 'Cambio de aceite para tu León III',
      lead: 'El precio más bajo.',
      cards: [1, 2, 3, 4, 5].map((n) => offerCard(n)),
      sum: { state: 'sum', line: 'Suma de las 5 piezas · una unidad de cada una, en 3 tiendas', amount: '15,00 €' },
      note: 'Precios con IVA, de tiendas distintas; el envío no está incluido.',
      ...props,
    }),
  );
const partCards = (html: string) => html.split(/(?=<li [^>]*data-testid="oil-change-card")/).slice(1);

describe('HomeOilChange (S19.8 target 9)', () => {
  it('is a section named by its h2, one list of five part cards then the sum card, in the order given', () => {
    const html = oilChange();
    const id = /<h2\b[^>]*\sid="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(/^<section [^>]*>/.exec(html)?.[0]).toContain(`aria-labelledby="${id}"`);
    expect(/<ul [^>]*>/.exec(html)?.[0]).toContain(`aria-labelledby="${id}"`);
    expect(count(html, 'data-testid="oil-change-card"')).toBe(5);
    const order = [1, 2, 3, 4, 5].map((n) => html.indexOf(`>Pieza ${n}</h3>`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html.indexOf('data-testid="oil-change-sum"')).toBeGreaterThan(order[4]);
  });

  it('draws an offer card: its drawing, h3, a product link with the car, and a /go anchor without the car (ACs 8, 9)', () => {
    const [card] = partCards(oilChange());
    expect(card).toContain('data-state="offer"');
    expect(card).toMatch(/aria-hidden="true"[^>]*><svg[^>]*data-illustration="filtros-de-aire"/);
    expect(card).toMatch(/<a [^>]*href="\/producto\/p-1\?coche=seat-x"[^>]*data-testid="oil-change-product-link"[^>]*>[\s\S]*?Producto 1/);
    const shop = /<a [^>]*data-testid="oil-change-shop-link"[^>]*>/.exec(card)?.[0] ?? '';
    expect(shop).toContain('href="/go/1"');
    expect(shop).toContain('rel="sponsored nofollow"');
    expect(shop).toContain('aria-label="Pieza 1: 1,00 € en Tienda 1"');
    expect(shop).not.toContain('coche');
    expect(shop).not.toContain('target=');
    expect(card).toContain('1,00 €');
    expect(card).toContain('en Tienda 1');
  });

  it('draws the volume tag with its spoken prefix only when given', () => {
    const html = oilChange({
      cards: [offerCard(1, { volume: { text: '4 L', spoken: 'Volumen: 4 L' } }), ...[2, 3, 4, 5].map((n) => offerCard(n))],
    });
    expect(count(html, 'data-testid="oil-change-volume"')).toBe(1);
    expect(partCards(html)[0]).toContain('Volumen: 4 L');
    expect(partCards(html)[0]).toContain('>4 L<');
  });

  it('draws an empty slot with no price and no /go anchor, its link present or absent (ACs 10, 11)', () => {
    const html = oilChange({
      cards: [offerCard(1), offerCard(2), offerCard(3), emptyCard(4, true), emptyCard(5, false)],
      sum: { state: 'missing', line: 'Sin suma: falta alguna pieza compatible con tu coche' },
    });
    const [, , , linked, bare] = partCards(html);
    for (const slot of [linked, bare]) {
      expect(slot).toContain('data-state="empty"');
      expect(slot).toContain('Sin producto compatible');
      expect(slot).not.toContain('/go/');
      expect(slot).not.toContain('€');
      expect(slot).not.toContain('oil-change-shop-link');
    }
    expect(linked).toMatch(/<a [^>]*href="\/categoria\/c-4\?coche=seat-x"[^>]*aria-label="Ver la categoría: Pieza 4"|<a [^>]*aria-label="Ver la categoría: Pieza 4"[^>]*href="\/categoria\/c-4\?coche=seat-x"/);
    expect(bare).not.toContain('<a');
    // The slot keeps its own place: the fourth card.
    expect(linked).toContain('>Pieza 4</h3>');
  });

  it('shows the sum and its line in state sum, and only the missing line with no digit otherwise (ACs 13, 15)', () => {
    const sum = /data-testid="oil-change-sum"[\s\S]*$/.exec(oilChange())?.[0] ?? '';
    expect(sum).toContain('data-state="sum"');
    expect(sum).toMatch(/data-testid="oil-change-sum-amount"[^>]*>15,00 €</);
    expect(sum).toContain('en 3 tiendas');
    const missing = oilChange({
      cards: [offerCard(1), emptyCard(2, true), offerCard(3), offerCard(4), offerCard(5)],
      sum: { state: 'missing', line: 'Sin suma: falta alguna pieza compatible con tu coche' },
    });
    const card = /data-testid="oil-change-sum"[\s\S]*?<\/li>/.exec(missing)?.[0] ?? '';
    expect(card).toContain('data-state="missing"');
    expect(card).not.toContain('oil-change-sum-amount');
    expect(card.replace(/<[^>]+>/g, '')).not.toMatch(/\d|€/);
  });

  it('draws the note once, no button and no "Kit" (ACs 17, 18)', () => {
    const html = oilChange();
    expect(count(html, 'data-testid="oil-change-note"')).toBe(1);
    expect(html.indexOf('data-testid="oil-change-note"')).toBeGreaterThan(html.indexOf('</ul>'));
    expect(html).not.toContain('<button');
    expect(html).not.toMatch(/kit/i);
  });
});

// S19.8 CR-1 (D-34): the row's one progressive script. The row's box is 7 to 383, as measured at 390 px; a link keeps
// 8 px clear of it, which holds its 5 px ring. Real focus and real layout are the Tab probe's and ux-review's.
describe('HomeOilChangeReveal (S19.8 CR-1): a focused link scrolls into the row', () => {
  const focus = (left: number, right: number, { from = 100, keyboard = true } = {}) => {
    const row = { scrollLeft: from, getBoundingClientRect: () => ({ left: 7, right: 383 }) };
    const link = {
      matches: (selector: string) => selector === ':focus-visible' && keyboard,
      getBoundingClientRect: () => ({ left, right }),
    };
    revealInRow(row as unknown as HTMLElement, link as unknown as Element);
    return row.scrollLeft;
  };

  it('leaves the row where it is when the link and its ring are inside', () => {
    expect(focus(30, 192)).toBe(100);
    expect(focus(15, 375)).toBe(100);
  });

  it('scrolls just enough when the right or the left edge is cut', () => {
    expect(focus(236, 398)).toBe(123);
    expect(focus(-20, 142)).toBe(65);
  });

  it('scrolls when the link is inside but its ring is cut', () => {
    expect(focus(220, 381)).toBe(106);
    expect(focus(9, 171)).toBe(94);
  });

  it('leaves the row alone on a pointer focus, so a tap never moves the link from under the finger', () => {
    expect(focus(236, 398, { keyboard: false })).toBe(100);
  });
});
