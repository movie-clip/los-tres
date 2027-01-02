import { readFileSync } from 'node:fs';
import path from 'node:path';

import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { SearchBar } from '@/components/SearchBar';
import { SearchBarCloseOnLeave } from '@/components/SearchBarCloseOnLeave';
import { SiteHeader, type HeaderSearch } from '@/components/SiteHeader';

// The header takes finished strings. These cover the search part (the field's form, the button and the bar it
// opens, S20.3), the rules that choose between field and button, and the theme switch's place.

const search: HeaderSearch = {
  action: '/buscar',
  formLabel: 'ETIQUETA-FORM',
  fieldLabel: 'ETIQUETA-CAMPO',
  placeholder: 'EJEMPLO',
  button: 'BOTON',
  closeLabel: 'CERRAR-BARRA',
  car: null,
};

const render = (given: HeaderSearch | null) =>
  renderToStaticMarkup(
    createElement(SiteHeader, { siteName: 'Sitio de prueba', homeHref: '/', themeLabel: 'TEMA', search: given }),
  );

/** A file with its line ends normalised and its CSS comments out, so a rule quoted in a comment pins nothing. */
const read = (file: string) =>
  readFileSync(path.join(process.cwd(), file), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** The first tag holding `needle`, and one attribute of a tag (its name in any letter case), or null. */
const tagOf = (html: string, needle: string) =>
  (html.match(/<[a-z][^>]*>/g) ?? []).find((tag) => tag.includes(needle)) ?? '';
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1] ?? null;

const barOf = (html: string) => /<dialog\b[\s\S]*<\/dialog>/.exec(html)?.[0] ?? '';
const fieldFormOf = (html: string) => /<form\b[^>]*data-testid="header-search"[\s\S]*?<\/form>/.exec(html)?.[0] ?? '';

describe('SiteHeader search part (S20.3)', () => {
  it('keeps the site-name link, then the GET form of the field, then the button, then the bar', () => {
    const html = render(search);
    expect(html).toMatch(/<a [^>]*data-testid="site-header-link"[^>]*href="\/"[^>]*>Sitio de prueba</);
    const order = ['site-header-link', '"header-search"', '"search-bar-open"', '"search-bar"', '"header-bar-search"'];
    const at = order.map((needle) => html.indexOf(needle));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('draws the header field: a GET form to /buscar, named field, placeholder, magnifier, no label, hint, value or marker', () => {
    const html = fieldFormOf(render(search));
    const form = tagOf(html, '<form');
    expect(attr(form, 'role')).toBe('search');
    expect(attr(form, 'method')).toBe('get');
    expect(attr(form, 'action')).toBe('/buscar');
    expect(attr(form, 'aria-label')).toBe('ETIQUETA-FORM');
    const input = tagOf(html, 'header-search-input');
    expect(attr(input, 'name')).toBe('q');
    expect(attr(input, 'aria-label')).toBe('ETIQUETA-CAMPO');
    expect(attr(input, 'placeholder')).toBe('EJEMPLO');
    expect(attr(input, 'value')).toBeNull();
    expect(input).not.toMatch(/autofocus/i);
    expect(html).toMatch(/<button [^>]*data-testid="header-search-button"[^>]*>BOTON</);
    expect(html.match(/<span [^>]*aria-hidden="true"/g)).toHaveLength(1);
    expect(html).not.toContain('<label');
    expect(html).not.toContain('aria-describedby');
    expect(html).not.toContain('data-search-page');
  });

  it('draws the button that opens the bar with no script: named as the field, announced as opening a dialog', () => {
    const html = render(search);
    const open = tagOf(html, 'search-bar-open');
    const id = attr(tagOf(barOf(html), 'search-bar"'), 'id');
    expect(id).toBeTruthy();
    expect(attr(open, 'type')).toBe('button');
    expect(attr(open, 'aria-label')).toBe('ETIQUETA-CAMPO');
    expect(attr(open, 'aria-haspopup')).toBe('dialog');
    expect(attr(open, 'command')).toBe('show-modal');
    expect(attr(open, 'commandfor')).toBe(id);
    expect(attr(open, 'popovertarget')).toBe(id);
    expect(html).toMatch(/data-testid="search-bar-open"[^>]*>(?:<span [^>]*><\/span>)<span [^>]*>BOTON<\/span><\/button>/);
  });

  it('draws the bar closed: a dialog named as the field, its close button, then a field that takes the focus, with no magnifier', () => {
    const bar = barOf(render(search));
    const dialog = tagOf(bar, '<dialog');
    expect(attr(dialog, 'popover')).toBe('auto');
    expect(attr(dialog, 'closedby')).toBe('any');
    expect(attr(dialog, 'aria-label')).toBe('ETIQUETA-CAMPO');
    expect(dialog).not.toMatch(/\sopen\b/);
    const close = tagOf(bar, 'search-bar-close');
    expect(attr(close, 'aria-label')).toBe('CERRAR-BARRA');
    expect(attr(close, 'command')).toBe('close');
    expect(attr(close, 'commandfor')).toBe(attr(dialog, 'id'));
    expect(attr(close, 'popovertarget')).toBe(attr(dialog, 'id'));
    expect(attr(close, 'popovertargetaction')).toBe('hide');
    expect(bar.indexOf('search-bar-close')).toBeLessThan(bar.indexOf('<form'));

    const form = tagOf(bar, '<form');
    expect(attr(form, 'role')).toBe('search');
    expect(attr(form, 'method')).toBe('get');
    expect(attr(form, 'action')).toBe('/buscar');
    expect(attr(form, 'data-testid')).toBe('header-bar-search');
    const input = tagOf(bar, 'header-bar-search-input');
    expect(attr(input, 'id')).toBe('search-bar-q');
    expect(attr(input, 'name')).toBe('q');
    expect(attr(input, 'aria-label')).toBe('ETIQUETA-CAMPO');
    expect(attr(input, 'placeholder')).toBe('EJEMPLO');
    expect(attr(input, 'value')).toBeNull();
    expect(input).toMatch(/autofocus/i);
    expect(bar).toMatch(/<button [^>]*data-testid="header-bar-search-button"[^>]*>BOTON</);
    expect(bar.slice(bar.indexOf('<form'))).not.toContain('aria-hidden');
    expect(bar).not.toContain('data-search-page');
  });

  it('mounts the piece that closes the bar when the page is left, on the bar it draws, and adds no markup for it (D-41)', () => {
    const parts = Children.toArray((SearchBar(search) as ReactElement<{ children: ReactNode }>).props.children);
    const piece = parts.find((part) => isValidElement(part) && part.type === SearchBarCloseOnLeave);
    expect(piece).toMatchObject({ props: { barId: attr(tagOf(barOf(render(search)), '<dialog'), 'id') } });
    expect(render(search)).toMatch(/<\/dialog><\/header>$/);
  });

  it('carries the car in both forms, once each, and in neither with no car', () => {
    const hidden = (html: string) => (html.match(/<input\b[^>]*type="hidden"[^>]*>/g) ?? []).map((tag) => attr(tag, 'value'));
    const html = render({ ...search, car: 'un-coche' });
    expect(hidden(fieldFormOf(html))).toEqual(['un-coche']);
    expect(hidden(barOf(html))).toEqual(['un-coche']);
    expect(hidden(render(search))).toEqual([]);
  });

  it('draws no field, no button and no bar when no search is given', () => {
    const html = render(null);
    expect(html).toContain('data-testid="site-header-link"');
    for (const absent of ['<form', '<input', '<dialog', 'search-bar']) expect(html, absent).not.toContain(absent);
  });
});

// Which of the two shows is CSS alone: one server markup on every page. The pixel facts are the ux-review's.
describe('SiteHeader field or button (S20.3)', () => {
  const header = () => read('src/components/SiteHeader.module.css');
  const bar = () => read('src/components/SearchBar.module.css');

  it('shows the field from 47.5rem only, and never on a page that owns a search form', () => {
    expect(header()).toMatch(/^\.field\s*\{\s*display:\s*none;\s*\}/m);
    expect(header()).toMatch(/@media not all and \(max-width: 47\.49rem\)\s*\{\s*\.field\s*\{[^}]*display:\s*block;/);
    const shown = header().indexOf('@media not all and (max-width: 47.49rem)');
    const hidden = header().search(/^:global\(body:has\(\[data-search-page\]\)\)\s+\.field\s*\{\s*display:\s*none;\s*\}/m);
    expect(hidden).toBeGreaterThan(shown);
  });

  it('hides the button from 47.5rem, except on a page that owns a search form', () => {
    expect(bar()).toMatch(/^\.open\s*\{[^}]*display:\s*inline-flex;/m);
    expect(bar()).toMatch(
      /@media not all and \(max-width: 47\.49rem\)\s*\{\s*\.open\s*\{\s*display:\s*none;\s*\}\s*:global\(body:has\(\[data-search-page\]\)\)\s+\.open\s*\{\s*display:\s*inline-flex;\s*\}\s*\}/,
    );
  });

  it('without popover support hides the button everywhere and draws the bar in the flow below 47.5rem, but not on a page with its own form', () => {
    const fallback = bar().slice(bar().indexOf('@supports not selector(:popover-open)'));
    expect(fallback).toMatch(/^@supports not selector\(:popover-open\)\s*\{/);
    // Two rules, not one list: a browser without :has() drops a whole list that names it.
    expect(fallback).toMatch(/\n {2}\.open\s*\{\s*display:\s*none;\s*\}/);
    expect(fallback).toMatch(/\n {2}:global\(body:has\(\[data-search-page\]\)\)\s+\.open\s*\{\s*display:\s*none;\s*\}/);
    expect(fallback).toMatch(/@media \(max-width: 47\.49rem\)\s*\{\s*\.bar\s*\{[^}]*display:\s*block;[^}]*position:\s*static;/);
    expect(fallback).toMatch(/\n {2}:global\(body:has\(\[data-search-page\]\)\)\s+\.bar\s*\{\s*display:\s*none;\s*\}/);
  });

  it('sets no display on the closed bar, so the browser hides it until it is opened', () => {
    const supported = bar().slice(0, bar().indexOf('@supports not selector(:popover-open)'));
    const rules = [...supported.matchAll(/([^{}]*\.bar\b[^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.filter(([, body]) => /display:/.test(body))).toEqual([]);
  });

  it('keeps one row from 22rem up: the row wraps only below it', () => {
    expect(header()).toMatch(/^\.inner\s*\{[^}]*flex-wrap:\s*nowrap;/m);
    expect(header()).toMatch(/@media \(max-width: 21\.99rem\)\s*\{\s*\.inner\s*\{\s*flex-wrap:\s*wrap;/);
    expect(header().match(/flex-wrap:/g)).toHaveLength(2);
  });

  it('sizes the car slot by its siblings and the width alone: a size container with fixed bounds', () => {
    expect(header()).toMatch(/^\.car\s*\{[^}]*flex:\s*1 0 5\.5rem;[^}]*max-width:\s*10\.5rem;[^}]*container-type:\s*inline-size;/m);
    expect(header()).toMatch(/@media \(min-width: 40rem\)\s*\{[\s\S]*?\.car\s*\{\s*max-width:\s*15rem;/);
    expect(read('src/components/CarControl.module.css')).toMatch(/@container \(max-width: 7\.49rem\)\s*\{\s*\.words\s*\{/);
  });

  it('has the public chrome build the search part from the Search messages and SEARCH_PATH', () => {
    const chrome = read('src/app/PublicChrome.tsx');
    expect(chrome).toContain('action: SEARCH_PATH');
    expect(chrome).toContain("getTranslations('Search')");
    expect(chrome).toMatch(/placeholder: \w+\('headerPlaceholder'\)/);
    expect(chrome).toMatch(/closeLabel: tSearch\('closeLabel'\)/);
  });

  it('leaves the admin area without the search part', () => {
    const header = read('src/components/admin/AdminHeader.tsx');
    expect(header).not.toMatch(/SearchForm|SearchBar|SiteHeader/);
  });
});

// #398, S20.3: the switch's place is always there; the switch shows and takes the focus only once the head script has
// run. The header's markup order is tests/unit/theme.test.ts and the one browser journey is J13 (tests/e2e/theme.spec.ts).
describe('SiteHeader theme switch rules (#398, S20.3)', () => {
  const css = () => read('src/components/ThemeSwitch.module.css');
  const own = () => /^\.switch\s*\{([^}]*)\}/m.exec(css())?.[1] ?? '';

  it('keeps the place and hides the switch until the head script has set data-theme on html, and shows it only then', () => {
    expect(own()).toMatch(/visibility:\s*hidden;/);
    expect(own()).toMatch(/display:\s*inline-flex;/);
    expect(css()).toMatch(/:global\(html\[data-theme\]\)\s+\.switch\s*\{\s*visibility:\s*visible;\s*\}/);
    expect(css()).not.toMatch(/display:\s*none/);
  });

  it('keys the switch on the attribute alone, never on a media query, so no script shows no switch', () => {
    expect(css()).not.toMatch(/@media/);
  });

  it('sizes the place by the tap-target token, width and height, with or without script', () => {
    expect(own()).toMatch(/width:\s*var\(--tap-target\);/);
    expect(own()).toMatch(/height:\s*var\(--tap-target\);/);
    expect(own()).toMatch(/flex:\s*none;/);
  });

  it('has the public chrome read the Theme messages and hand the header its label', () => {
    const chrome = read('src/app/PublicChrome.tsx');
    expect(chrome).toContain("getTranslations('Theme')");
    expect(chrome).toMatch(/themeLabel=\{\w+\('toggleLabel'\)\}/);
  });

  it('leaves the admin header without the switch', () => {
    expect(read('src/components/admin/AdminHeader.tsx')).not.toMatch(/ThemeSwitch|theme-storage/);
  });
});
