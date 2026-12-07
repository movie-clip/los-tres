import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CategoryEmpty } from '@/components/CategoryEmpty';
import { GENERIC_ILLUSTRATION } from '@/components/CategoryIllustration';
import { HomeDepartments, type HomeDepartment } from '@/components/HomeDepartments';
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

describe('SearchForm, page and header presentations', () => {
  it('echoes the cleaned term in the page presentation only', () => {
    const page = search({ variant: 'page', value: 'filtro de aceite' });
    expect(page).toMatch(/<input [^>]*value="filtro de aceite"/);
    expect(page).toMatch(/<form [^>]*data-testid="search-form"/);
    expect(search({ variant: 'header', value: 'filtro', hint: null })).not.toMatch(/<input [^>]*value=/);
  });

  it('gives the header field an accessible name and no visible label or hint', () => {
    const html = search({ variant: 'header', hint: null });
    expect(html).not.toContain('<label');
    expect(html).toMatch(/<input [^>]*aria-label="Buscar un producto"/);
    expect(html).not.toContain('aria-describedby');
    expect(html).toMatch(/<form [^>]*data-testid="header-search"/);
  });

  it('keeps ids per presentation so two forms can share one document', () => {
    const ids = (html: string) => html.match(/<input [^>]*id="([^"]+)"/)?.[1];
    expect(new Set(['hero', 'page', 'header'].map((variant) => ids(search({ variant: variant as SearchFormProps['variant'] }))))).toHaveProperty('size', 3);
  });

  it('draws the magnifier in the hero only: the page and header forms are as before (S19.3 D7)', () => {
    expect(search({ variant: 'page' })).not.toContain('aria-hidden');
    expect(search({ variant: 'header', hint: null })).not.toContain('aria-hidden');
  });

  it('marks the forms that own the page search, and not the header form', () => {
    expect(search({ variant: 'hero' })).toContain('data-search-page');
    expect(search({ variant: 'page' })).toContain('data-search-page');
    expect(search({ variant: 'header', hint: null })).not.toContain('data-search-page');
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
  });

  it('still renders the link when homeLabel is given', () => {
    const html = renderToStaticMarkup(
      createElement(CategoryEmpty, { heading: 'h', body: 'b', homeLabel: 'Volver' }),
    );
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Volver</);
  });
});
