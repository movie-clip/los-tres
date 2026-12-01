import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { HomeSteps, type HomeStepsProps } from '@/components/HomeSteps';

import messages from '../../messages/es-ES.json';

// S17.4 ACs 37, 39, 41 and 38: the "Cómo funciona" section, rendered over the real es-ES copy. The
// component takes finished strings and a finished link; the page's wiring of the car into the link is
// home-page.test.ts. The empty page draws no steps (AC 42): home-no-categories.test.ts.

const HOME = messages.Home;
const STEPS: HomeStepsProps['steps'] = [
  { title: HOME.step1Title, body: HOME.step1Body },
  { title: HOME.step2Title, body: HOME.step2Body },
  { title: HOME.step3Title, body: HOME.step3Body },
];
const LINK = { href: '/como-nos-financiamos', label: messages.Footer.funding };

const html = renderToStaticMarkup(createElement(HomeSteps, { heading: HOME.stepsHeading, steps: STEPS, link: LINK }));

const items = (markup: string): string[] => markup.match(/<li\b[\s\S]*?<\/li>/g) ?? [];
const textOf = (markup: string): string => markup.replace(/<[^>]+>/g, '');

describe('HomeSteps (ACs 37, 39)', () => {
  it('is one section named by its h2, the only heading', () => {
    expect(html).toMatch(/^<section [^>]*data-testid="home-steps"/);
    const headings = html.match(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/g) ?? [];
    expect(headings).toHaveLength(1);
    const [heading = ''] = headings;
    expect(heading).toMatch(/^<h2\b/);
    expect(textOf(heading)).toBe(HOME.stepsHeading);
    const labelledBy = /<section [^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(heading).toContain(`id="${labelledBy}"`);
  });

  it('holds an ordered list of three items', () => {
    expect(html.match(/<ol\b/g)).toHaveLength(1);
    expect(html.match(/<ul\b/g)).toBeNull();
    expect(items(html)).toHaveLength(3);
  });

  it('numbers the items 1, 2 and 3 as real text, in order', () => {
    const numbers = items(html).map((item) => /<span [^>]*>(\d)<\/span>/.exec(item)?.[1]);
    expect(numbers).toEqual(['1', '2', '3']);
  });

  it('gives each item its title and body from the message file', () => {
    items(html).forEach((item, index) => {
      expect(textOf(item)).toBe(`${index + 1}${STEPS[index].title}${STEPS[index].body}`);
      expect(item).toContain(`>${STEPS[index].title}<`);
      expect(item).toMatch(new RegExp(`<p [^>]*>${STEPS[index].body.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</p>`));
    });
  });

  it('draws the titles as text and not as headings (AC 4)', () => {
    for (const { title } of STEPS) expect(html).not.toMatch(new RegExp(`<h[1-6]\\b[^>]*>${title}`));
  });

  it('closes with the financing link, after the list, to the address it is given', () => {
    const link = /<a\b[^>]*data-testid="home-funding-link"[^>]*>([^<]*)<\/a>/.exec(html);
    expect(link?.[1]).toBe(messages.Footer.funding);
    expect(link?.[0]).toContain('href="/como-nos-financiamos"');
    expect(html.indexOf('home-funding-link')).toBeGreaterThan(html.indexOf('</ol>'));
    expect(html.match(/<a\b/g)).toHaveLength(1);
  });

  it('keeps the car in the financing link when the page gives it one (AC 20)', () => {
    const withCar = renderToStaticMarkup(
      createElement(HomeSteps, {
        heading: HOME.stepsHeading,
        steps: STEPS,
        link: { href: '/como-nos-financiamos?coche=seat-leon', label: LINK.label },
      }),
    );
    expect(withCar).toContain('href="/como-nos-financiamos?coche=seat-leon"');
  });
});

describe('HomeSteps claims and source (ACs 38, 41)', () => {
  it('says what the product keeps: IVA included, the date of each price, the shop as the place to buy', () => {
    expect(HOME.step2Body).toMatch(/IVA incluido/);
    expect(HOME.step2Body).toMatch(/fecha de cada precio/);
    expect(HOME.step3Body).toMatch(/compras allí/);
    expect(HOME.step3Body).toMatch(/de la tienda/);
  });

  it('claims nothing about freshness, popularity or the cost of shipping', () => {
    const claims = /actualizad|tiempo real|popular|vendid|mejores|recomendad|gastos de envío|envío gratis|coste de envío/i;
    expect(textOf(html)).not.toMatch(claims);
  });

  it('is static: no client marker, no hook, no storage, no data read', () => {
    const code = readFileSync(path.resolve(process.cwd(), 'src/components/HomeSteps.tsx'), 'utf8');
    expect(code).not.toMatch(/^\s*['"]use client['"]/m);
    expect(code).not.toMatch(/\buse(State|Effect|LayoutEffect|SyncExternalStore|Reducer)\b/);
    expect(code).not.toMatch(/localStorage|document\.cookie|fetch\(|@\/server|@\/db/);
    expect(html).not.toContain('<script');
  });
});
