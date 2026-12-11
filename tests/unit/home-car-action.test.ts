import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HomeCarAction, RecentCarRow, type HomeCarActionProps, type RecentCarStrings } from '@/components/HomeCarAction';
import { fillCarSlots, homeCarView, knownCarSlugs, recentCarChips, tileLetters } from '@/components/recent-cars';
import type { PickerMake } from '@/server/car/picker';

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

const RECENT: RecentCarStrings = {
  label: 'RECIENTES',
  title: '{make} {model}',
  name: '{make} {model} {engine}',
  forget: 'OLVIDAR {car}',
  forgotten: 'OLVIDADO {car}',
  add: 'MAS',
  addLabel: 'MAS-NOMBRE',
};

const STRINGS: HomeCarActionProps['strings'] = {
  select: 'ELEGIR',
  change: 'CAMBIAR',
  changeLabel: 'CAMBIAR-NOMBRE',
  hint: 'PISTA',
  dialog: { title: 'T', close: 'C', closeLabel: 'CL', picker: {} as HomeCarActionProps['strings']['dialog']['picker'] },
  recent: RECENT,
};

function render(props: Partial<HomeCarActionProps> = {}): string {
  const full: HomeCarActionProps = {
    car: null,
    options: [],
    links: { ...LINKS, remove: '/' },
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
    const fallback = withCar({ links: { select: LINKS.select, change: null, remove: null } });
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
        links: { ...LINKS, remove: null },
        strings: STRINGS,
      }),
    );
    expect(named).toContain(long);
    expect(named).not.toContain('424242');
  });
});

// S19.9: the recent cars seen through the picker tree. Invented tree, shaped as the picker's.
const engine = (slug: string, label: string) => ({ slug, label, detail: 'D' });
const TREE: PickerMake[] = [
  {
    slug: 'seat',
    label: 'Seat',
    heading: 'H',
    models: [
      {
        slug: 'seat-leon-iii',
        label: 'León III',
        detail: 'D',
        heading: 'H',
        engines: [engine('seat-a', '1.6 TDI'), engine('seat-b', '2.0 TDI')],
      } as PickerMake['models'][number],
    ],
  },
  {
    slug: 'citroen',
    label: 'Citroën',
    heading: 'H',
    models: [
      {
        slug: 'citroen-c3',
        label: 'C3 Aircross I',
        detail: 'D',
        heading: 'H',
        engines: [engine('citroen-a', '1.2 PureTech')],
      } as PickerMake['models'][number],
    ],
  },
];

describe('recent cars through the tree (S19.9 ACs 11, 12, 22; target 8)', () => {
  it('keeps the stored order and labels each car from the tree', () => {
    expect(recentCarChips(['citroen-a', 'seat-b'], TREE)).toEqual([
      { slug: 'citroen-a', make: 'Citroën', model: 'C3 Aircross I', engine: '1.2 PureTech', letters: 'CI' },
      { slug: 'seat-b', make: 'Seat', model: 'León III', engine: '2.0 TDI', letters: 'SE' },
    ]);
  });

  it('gives no chip for a slug the tree misses, and none at all for an empty tree', () => {
    expect(recentCarChips(['retirado', 'seat-a'], TREE).map((chip) => chip.slug)).toEqual(['seat-a']);
    expect(recentCarChips(['seat-a'], [])).toEqual([]);
  });

  it('takes the first two letters of the make in es-ES capitals, or what a short make has', () => {
    expect(tileLetters('Citroën')).toBe('CI');
    expect(tileLetters('Škoda')).toBe('ŠK');
    expect(tileLetters('x')).toBe('X');
  });

  it('knows every engine slug of the tree, and none of an empty tree', () => {
    expect([...knownCarSlugs(TREE)].sort()).toEqual(['citroen-a', 'seat-a', 'seat-b']);
    expect(knownCarSlugs([]).size).toBe(0);
  });
});

describe('which view the action draws (S19.9 D-24; target 9)', () => {
  it('draws the row with chips, the car line with none and an address car, else the select block', () => {
    expect(homeCarView(1, false)).toBe('row');
    expect(homeCarView(4, true)).toBe('row');
    expect(homeCarView(0, true)).toBe('line');
    expect(homeCarView(0, false)).toBe('select');
  });
});

describe('the recent car row (S19.9 ACs 21 to 24, 27, 28, 42, 51; target 10)', () => {
  const chips = recentCarChips(['seat-a', 'citroen-a'], TREE);
  const row = (pressed: string | null) =>
    renderToStaticMarkup(
      createElement(RecentCarRow, { chips, pressed, strings: RECENT, onPick() {}, onForget() {}, onAdd() {} }),
    );
  const html = row('seat-a');
  const items = html.match(/<li\b[\s\S]*?<\/li>/g) ?? [];

  it('is a list named by the label, one item per chip in order, then the add item', () => {
    expect(html).toMatch(/^<ul\b[^>]*role="list"[^>]*aria-label="RECIENTES"/);
    expect(html).not.toContain('role="group"');
    expect(items).toHaveLength(3);
    expect(items[0]).toContain('aria-label="Seat León III 1.6 TDI"');
    expect(items[1]).toContain('aria-label="Citroën C3 Aircross I 1.2 PureTech"');
    expect(items[2]).toMatch(/<button type="button"[^>]*aria-label="MAS-NOMBRE"[^>]*aria-haspopup="dialog"[^>]*>MAS<\/button>/);
  });

  it('marks only the pressed chip as pressed, and tells the others as not pressed', () => {
    expect(items[0]).toContain('aria-pressed="true"');
    expect(items[1]).toContain('aria-pressed="false"');
    for (const pressed of [null, 'otro']) {
      const none = row(pressed);
      expect(none).not.toContain('aria-pressed="true"');
      expect(none.match(/aria-pressed="false"/g)).toHaveLength(2);
    }
  });

  it('draws the two visible lines, the tile hidden from assistive technology, and an x named by the forget template', () => {
    expect(items[0]).toMatch(/<span [^>]*aria-hidden="true"[^>]*>SE<\/span>/);
    expect(items[0]).toContain('>Seat León III<');
    expect(items[0]).toContain('>1.6 TDI<');
    for (const [index, name] of [
      [0, 'Seat León III 1.6 TDI'],
      [1, 'Citroën C3 Aircross I 1.2 PureTech'],
    ] as const) {
      expect(items[index]).toMatch(
        new RegExp(`<button type="button"[^>]*aria-label="OLVIDAR ${name}"[^>]*><span aria-hidden="true">×</span></button>`),
      );
    }
  });

  it('fills the car slots in one pass: a value holding a placeholder is never expanded', () => {
    expect(fillCarSlots('{make} {model} {engine}', { make: 'A', model: 'B', engine: 'C' })).toBe('A B C');
    expect(fillCarSlots('X {car}', { car: '{make}', make: 'NO' })).toBe('X {make}');
  });
});

describe('the server markup with a stored list (S19.9 ACs 32, 33; target 11)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws today\'s select block or car line, with no row and no status line, whatever storage holds', () => {
    const store: Record<string, string> = { 'mi-coche': 'seat-a,citroen-a' };
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => void (store[key] = value),
        removeItem: (key: string) => void delete store[key],
      },
    });
    for (const html of [render({ options: TREE }), withCar({ options: TREE })]) {
      expect(html).not.toContain('<ul');
      expect(html).not.toContain('role="status"');
      expect(html).not.toContain('RECIENTES');
    }
    expect(textOf(render({ options: TREE }))).toBe('ELEGIR PISTA');
    expect(textOf(withCar({ options: TREE }))).toBe('Seat León III 1.6 TDI CAMBIAR');
  });
});

describe('HomeCarAction source (S17.4 ACs 11, 18, 53)', () => {
  const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), 'utf8');

  it('picks through the shared pick path, runs no effect, and reaches storage only through car-storage (S19.9)', () => {
    const code = read('src/components/HomeCarAction.tsx');
    expect(code).toMatch(/\bpickCar\b/);
    expect(code).not.toMatch(/\buseEffect\b|\buseLayoutEffect\b/);
    expect(code).not.toMatch(/localStorage|sessionStorage|document\.cookie/);
    expect(code).toMatch(/from '\.\/car-storage'/);
  });

  it('never clamps or truncates the car name in its styles', () => {
    const css = read('src/components/HomeCarAction.module.css');
    expect(css).not.toMatch(/line-clamp|text-overflow|white-space:\s*nowrap/);
    expect(css).toMatch(/overflow-wrap:\s*anywhere/);
  });
});
