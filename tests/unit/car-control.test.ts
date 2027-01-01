import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CAR_CHANGE_ID } from '@/components/car-pick';
import { CarControl, type CarControlProps } from '@/components/CarControl';
import { CarNotice } from '@/components/CarNotice';

// M3 (#339): the three states of the car control, rendered as the server draws them (before hydration
// the actions are plain links, so a visitor without script still reaches the picker). The journeys J4
// and J5 keep the dialog and the no-script round trip in a browser.

const CAR = {
  slug: 'seat-leon-iii-2012-2020-1-6-tdi-105cv',
  makeSlug: 'seat',
  modelSlug: 'seat-leon-iii',
  name: 'Seat León III 1.6 TDI',
};
const SHORT = 'León III';

const LINKS = {
  select: '/mi-coche?volver=%2F',
  change: `/mi-coche?coche=${CAR.slug}&volver=%2F`,
  remove: '/',
};

/** The finished strings of one state: the two car strings are null with no car, as the chrome sends them. */
function strings(withCar: boolean): CarControlProps['strings'] {
  return {
    groupLabel: 'GRUPO',
    select: 'SELECCIONAR',
    short: withCar ? SHORT : null,
    changeNamed: withCar ? `CAMBIAR: ${CAR.name}` : null,
    removeLabel: 'QUITAR-ETIQUETA',
    dialog: {
      title: 'T',
      close: 'C',
      closeLabel: 'CL',
      picker: {} as CarControlProps['strings']['dialog']['picker'],
    },
  };
}

function render(props: Partial<CarControlProps>): string {
  const full: CarControlProps = {
    car: null,
    unrecognised: null,
    cochePresent: false,
    options: [],
    links: LINKS,
    strings: strings(false),
    ...props,
  };
  return renderToStaticMarkup(createElement(CarControl, full));
}

const anchor = (html: string, testId: string) =>
  html.match(new RegExp(`<a\\b[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? null;

/** Every link of the control, in order, as [test id, accessible name, the texts a reader could see]. */
const controls = (html: string) =>
  [...html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map(([, tag, attributes, inside]) => ({
    tag,
    testId: /data-testid="([^"]*)"/.exec(attributes)?.[1],
    name: /aria-label="([^"]*)"/.exec(attributes)?.[1],
    texts: inside
      .split(/<[^>]*>/)
      .map((text) => text.trim())
      .filter((text) => text !== ''),
  }));

// S20.3 (AC 33 to 41): one control with no car, one chip of two controls with a car. Each holds its phone words and its
// wide words; the stylesheet shows one of the two, and the accessible name is the same whichever is shown.
describe('CarControl states (M3, S20.3)', () => {
  it('with no car holds one link to the picker page, its phone words and wide words under one name', () => {
    const html = render({});
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="GRUPO"');
    expect(controls(html)).toEqual([
      { tag: 'a', testId: 'car-select', name: 'SELECCIONAR', texts: ['GRUPO', 'SELECCIONAR'] },
    ]);
    expect(anchor(html, 'car-select')).toContain(`href="${LINKS.select}"`);
    expect(html).not.toContain('<dialog');
  });

  it('with a car holds two links: the car, short and full, named as the change, and the remove mark', () => {
    const html = render({ car: CAR, strings: strings(true) });
    expect(controls(html)).toEqual([
      { tag: 'a', testId: 'car-change', name: `CAMBIAR: ${CAR.name}`, texts: [SHORT, CAR.name] },
      { tag: 'a', testId: 'car-remove', name: 'QUITAR-ETIQUETA', texts: ['×'] },
    ]);
    expect(anchor(html, 'car-change')).toContain(`href="${LINKS.change.replace(/&/g, '&amp;')}"`);
    expect(anchor(html, 'car-change')).toContain(`id="${CAR_CHANGE_ID}"`);
    const remove = anchor(html, 'car-remove');
    expect(remove).toContain(`href="${LINKS.remove}"`);
    expect(remove).not.toContain('coche');
    expect(html).toContain('aria-label="GRUPO"');
  });

  it('with a car and no change link falls back to the picker link', () => {
    const html = render({
      car: CAR,
      links: { select: LINKS.select, change: null, remove: null },
      strings: strings(true),
    });
    expect(anchor(html, 'car-change')).toContain(`href="${LINKS.select}"`);
    expect(anchor(html, 'car-remove')).toContain('href="/"');
  });

  it('with an unrecognised car draws the no-car control, never a car it does not know', () => {
    const html = render({ car: null, unrecognised: 'gone-car', cochePresent: true });
    expect(controls(html).map(({ testId }) => testId)).toEqual(['car-select']);
    expect(html).not.toContain('gone-car');
    expect(html).not.toContain(CAR_CHANGE_ID);
  });
});

describe('CarNotice (M3)', () => {
  it('is a note carrying the finished sentence, with no control and no script', () => {
    const html = renderToStaticMarkup(createElement(CarNotice, { text: 'No reconocemos ese coche.' }));
    expect(html).toMatch(/^<p\b[^>]*role="note"[^>]*>No reconocemos ese coche\.<\/p>$/);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<a ');
  });

  it('escapes the sentence it is given', () => {
    const html = renderToStaticMarkup(createElement(CarNotice, { text: '<script>x()</script>' }));
    expect(html).not.toContain('<script>');
  });
});
