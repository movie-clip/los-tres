import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { HomeCarAction, type HomeCarActionProps } from '@/components/HomeCarAction';

// S19.3 F7 (ACs 21 to 23; S17.4 ACs 10, 15, 16, 18): the states of the home car line, rendered as the
// server draws them. A static render is the page without script: the select action and "Cambiar" are plain
// anchors to the picker page. With script they are buttons that open the dialog; that swap is not
// observable here, so J6 of the e2e presses them. Strings are sentinels: the copy itself is pinned by
// home-page.test.ts over the real message file. The line has no visible "Tu coche" label and no
// "Ver productos para tu coche" link (Q-11).

const CAR = {
  slug: 'seat-leon-iii-2012-2020-1-6-tdi-105cv',
  makeSlug: 'seat',
  modelSlug: 'seat-leon-iii',
  name: 'Seat León III 1.6 TDI',
};

const LINKS = {
  select: '/mi-coche?volver=%2F',
  change: `/mi-coche?marca=seat&modelo=seat-leon-iii&volver=%2F%3Fcoche%3D${CAR.slug}`,
};

const STRINGS: HomeCarActionProps['strings'] = {
  select: 'ELEGIR',
  change: 'CAMBIAR',
  changeLabel: 'CAMBIAR-NOMBRE',
  hint: 'PISTA',
  dialog: { title: 'T', close: 'C', closeLabel: 'CL', picker: {} as HomeCarActionProps['strings']['dialog']['picker'] },
};

function render(props: Partial<HomeCarActionProps> = {}): string {
  const full: HomeCarActionProps = {
    car: null,
    options: [],
    links: LINKS,
    strings: STRINGS,
    ...props,
  };
  return renderToStaticMarkup(createElement(HomeCarAction, full));
}

const withCar = (extra: Partial<HomeCarActionProps> = {}) => render({ car: CAR, ...extra });

const anchor = (html: string, testId: string) =>
  html.match(new RegExp(`<a\\b[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? null;
const hrefOf = (tag: string | null) => /href="([^"]*)"/.exec(tag ?? '')?.[1]?.replaceAll('&amp;', '&');
const textOf = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('HomeCarAction with no car (S19.3 AC 21; S17.4 AC 10)', () => {
  const html = render();

  it('draws the select action and the hint, and no other text: no "Tu coche" label (AC 22)', () => {
    expect(html).toContain('data-testid="home-car-action"');
    expect(html).toMatch(/<p [^>]*>PISTA<\/p>/);
    expect(textOf(html)).toBe('ELEGIR PISTA');
  });

  it('draws the select action as a link to the picker page and its glyph as decoration', () => {
    const select = anchor(html, 'home-car-select');
    expect(select).not.toBeNull();
    expect(hrefOf(select)).toBe(LINKS.select);
    const inside = html.slice(html.indexOf('data-testid="home-car-select"'), html.indexOf('</a>'));
    expect(inside).toMatch(/<span [^>]*aria-hidden="true"[^>]*><\/span>/);
  });

  it('draws no car name, no browse link, no change action, no removal and no dialog', () => {
    expect(html).not.toContain('home-car-name');
    expect(html).not.toContain('home-car-browse');
    expect(html).not.toContain('home-car-change');
    expect(html).not.toContain('CAMBIAR');
    expect(html).not.toMatch(/quitar/i);
    expect(html).not.toContain('<dialog');
  });

  it('is not a group named after the car and draws no heading, so the header keeps the one group (D-I, AC 4)', () => {
    expect(html).not.toContain('role="group"');
    expect(html).not.toMatch(/<h[1-6]\b/);
  });
});

describe('HomeCarAction with a recognised car (S19.3 ACs 22, 23; S17.4 ACs 15, 16, 19)', () => {
  const html = withCar();

  it('draws the car glyph, the car name and "Cambiar", and no other text: no label, no hint, no browse link (AC 22)', () => {
    expect(html).toMatch(/data-testid="home-car-name"[^>]*>Seat León III 1\.6 TDI</);
    expect(textOf(html)).toBe('Seat León III 1.6 TDI CAMBIAR');
    expect(html).not.toContain('home-car-browse');
    // The glyph is decoration, before the name.
    const beforeName = html.slice(0, html.indexOf('data-testid="home-car-name"'));
    expect(beforeName).toMatch(/<span [^>]*aria-hidden="true"[^>]*><\/span>/);
  });

  it('draws "Cambiar" as a link to the picker at the car, with the longer accessible name (AC 23)', () => {
    const change = anchor(html, 'home-car-change');
    expect(change).not.toBeNull();
    expect(hrefOf(change)).toBe(LINKS.change);
    expect(change).toContain('aria-label="CAMBIAR-NOMBRE"');
    expect(html).toMatch(/data-testid="home-car-change"[^>]*>CAMBIAR</);
  });

  it('falls back to the picker page when there is no change address', () => {
    const fallback = withCar({ links: { select: LINKS.select, change: null } });
    expect(hrefOf(anchor(fallback, 'home-car-change'))).toBe(LINKS.select);
  });

  it('draws no select button, no removal and no dialog (S17.4 AC 16)', () => {
    expect(html).not.toContain('home-car-select');
    expect(html).not.toContain('ELEGIR');
    expect(html).not.toMatch(/quitar/i);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<dialog');
    expect(html).not.toContain('role="group"');
  });

  it('draws the name it is given, never a database id, and a long name in full (AC 23)', () => {
    const long = 'Citroën C3 Aircross I (2017-) 1.2 PureTech 110 CV con un nombre muy largo que se parte en líneas';
    const named = renderToStaticMarkup(
      createElement(HomeCarAction, {
        car: { ...CAR, name: long, id: 424242 } as HomeCarActionProps['car'],
        options: [],
        links: LINKS,
        strings: STRINGS,
      }),
    );
    expect(named).toContain(long);
    expect(named).not.toContain('424242');
  });
});

describe('HomeCarAction source (S17.4 ACs 11, 18, 53)', () => {
  const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), 'utf8');

  it('picks through the shared pick path and runs no effect and no storage access of its own', () => {
    const code = read('src/components/HomeCarAction.tsx');
    expect(code).toMatch(/\bpickCar\b/);
    expect(code).not.toMatch(/\buseEffect\b|\buseLayoutEffect\b/);
    expect(code).not.toMatch(/localStorage|sessionStorage|document\.cookie|car-storage/);
  });

  it('never clamps or truncates the car name in its styles', () => {
    const css = read('src/components/HomeCarAction.module.css');
    expect(css).not.toMatch(/line-clamp|text-overflow|white-space:\s*nowrap/);
    expect(css).toMatch(/overflow-wrap:\s*anywhere/);
  });
});
