import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { LegalNoticeContent } from '@/app/(public)/aviso-legal/content';
import { FundingContent } from '@/app/(public)/como-nos-financiamos/content';
import { PrivacyContent } from '@/app/(public)/privacidad/content';
import { DemoNotice } from '@/components/DemoNotice';
import { SiteFooter } from '@/components/SiteFooter';
import type { OwnerIdentity } from '@/config/owner';
import { yearInMadrid } from '@/i18n/year';

import messages from '../../messages/es-ES.json';

// The three legal content components take a translator and finished values, so
// they render here with the real messages and obviously fake identity values.

const SITE = 'Sitio de Prueba';
const OWNER: OwnerIdentity = {
  name: 'Titular de Prueba S.L.',
  nif: 'B00000000',
  address: 'Calle Falsa 123, 28000 Madrid',
  contactEmail: 'contacto@example.test',
  registry: 'Registro de prueba, tomo 1, folio 1',
};

const translator = (namespace: 'LegalNotice' | 'Privacy' | 'Funding') =>
  createTranslator({ locale: 'es-ES', messages, namespace, onError: (error) => { throw error; } });

const legalNotice = (owner: OwnerIdentity = OWNER) =>
  renderToStaticMarkup(
    createElement(LegalNoticeContent, {
      t: translator('LegalNotice') as never,
      siteName: SITE,
      owner,
    }),
  );
const privacy = (owner: OwnerIdentity = OWNER) =>
  renderToStaticMarkup(
    createElement(PrivacyContent, { t: translator('Privacy') as never, siteName: SITE, owner }),
  );
const funding = () =>
  renderToStaticMarkup(
    createElement(FundingContent, { t: translator('Funding') as never, siteName: SITE }),
  );

const count = (html: string, needle: string) => html.split(needle).length - 1;
const text = (html: string) => html.replace(/<[^>]*>/g, ' ');

describe('LegalNoticeContent', () => {
  it('renders the heading, the four required identity items and the registry item when set', () => {
    const html = legalNotice();
    expect(html).toContain(`<h1`);
    expect(html).toContain(messages.LegalNotice.heading);
    expect(count(html, '<li')).toBe(5);
    expect(html).toContain(`Titular: ${OWNER.name}`);
    expect(html).toContain(OWNER.nif);
    expect(html).toContain(OWNER.address);
    expect(html).toContain('Datos registrales: Registro de prueba, tomo 1, folio 1');
  });

  it('shows no Datos registrales item at all when the registry is null', () => {
    const html = legalNotice({ ...OWNER, registry: null });
    expect(count(html, '<li')).toBe(4);
    expect(html).not.toContain('Datos registrales');
    expect(html).not.toContain('Registro de prueba');
  });

  it('puts the registry item last in the list', () => {
    const html = legalNotice();
    const items = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => text(m[1]).trim());
    expect(items).toHaveLength(5);
    expect(items[4]).toContain('Datos registrales');
  });

  it('links the contact email as mailto: with the address as the link text', () => {
    const html = legalNotice();
    expect(html).toContain(`href="mailto:${OWNER.contactEmail}"`);
    expect(html).toMatch(new RegExp(`<a[^>]*>${OWNER.contactEmail}</a>`));
  });

  it('shows the site name in the body and leaves no placeholder or marker', () => {
    const html = legalNotice();
    expect(html).toContain(SITE);
    const visible = text(html);
    expect(visible).not.toMatch(/[{}]/);
    expect(visible).not.toContain('**');
  });

  it('renders the six section headings in order', () => {
    const html = legalNotice();
    const headings = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]);
    expect(headings).toEqual([
      messages.LegalNotice.objectHeading,
      messages.LegalNotice.pricesHeading,
      messages.LegalNotice.demoHeading,
      messages.LegalNotice.ipHeading,
      messages.LegalNotice.linksHeading,
      messages.LegalNotice.lawHeading,
    ]);
  });

  it('escapes an owner value that looks like markup instead of parsing it', () => {
    const html = legalNotice({ ...OWNER, name: '<b>Titular</b> & {x}' });
    expect(html).toContain('&lt;b&gt;Titular&lt;/b&gt; &amp; {x}');
    expect(html).not.toContain('<b>Titular');
  });
});

describe('PrivacyContent', () => {
  it('renders one h1 and nine h2 in order', () => {
    const html = privacy();
    expect(count(html, '<h1')).toBe(1);
    const headings = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]);
    const p = messages.Privacy;
    expect(headings).toEqual([
      p.controllerHeading,
      p.cookiesHeading,
      p.dataHeading,
      p.leavingHeading,
      p.writingHeading,
      p.adminsHeading,
      p.recipientsHeading,
      p.rightsHeading,
      p.changesHeading,
    ]);
  });

  it('names the controller from the owner values', () => {
    const html = privacy();
    expect(html).toContain(OWNER.name);
    expect(html).toContain(OWNER.nif);
    expect(html).toContain(OWNER.address);
  });

  it('links the contact email twice (controller and rights) as mailto:', () => {
    const html = privacy();
    expect(count(html, `href="mailto:${OWNER.contactEmail}"`)).toBe(2);
  });

  it('links www.aepd.es to https://www.aepd.es with the parentheses outside the link', () => {
    const html = privacy();
    expect(count(html, 'href="https://www.aepd.es"')).toBe(1);
    expect(html).toMatch(/\(<a[^>]*href="https:\/\/www\.aepd\.es"[^>]*>www\.aepd\.es<\/a>\)/);
  });

  // S17.7 (D-13): the price sentence follows the searches one, with a lead-in of its own.
  it('renders the four data lead-ins in <strong>, the third naming Búsquedas and the fourth the price filter, and no ** marker', () => {
    const html = privacy();
    expect(count(html, '<strong>')).toBe(4);
    expect([...html.matchAll(/<strong>([^<]*)<\/strong>/g)].map((m) => m[1])).toEqual([
      'Clics hacia las tiendas.',
      'Registros del servidor.',
      'Búsquedas.',
      'Filtro de precio.',
    ]);
    expect(text(html)).not.toContain('**');
  });

  it('leaves no placeholder or tag text visible and offers no registry (not needed here)', () => {
    const html = privacy({ ...OWNER, registry: null });
    expect(text(html)).not.toMatch(/[{}<>]/);
    expect(html).not.toContain('Datos registrales');
  });

  it('never links anywhere but the mailto: address and the AEPD', () => {
    const hrefs = [...privacy().matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(new Set(hrefs)).toEqual(new Set([`mailto:${OWNER.contactEmail}`, 'https://www.aepd.es']));
  });
});

describe('FundingContent', () => {
  it('renders the heading with the site name, one intro paragraph and three bold lead-ins', () => {
    const html = funding();
    expect(html).toContain(messages.Funding.heading.replace('{siteName}', SITE));
    expect(count(html, '<h2')).toBe(0);
    expect(count(html, '<p')).toBe(1);
    expect(count(html, '<li')).toBe(3);
    expect(count(html, '<strong>')).toBe(3);
  });

  it('has no link and no leftover marker', () => {
    const html = funding();
    expect(html).not.toContain('<a');
    expect(text(html)).not.toMatch(/[{}]|\*\*/);
  });
});

// S20.3 (AC 59 to 63, 68, 70): the name block, the category list, the legal links and the year line.
describe('SiteFooter', () => {
  const LEGAL = [
    { href: '/aviso-legal', label: 'Aviso legal' },
    { href: '/privacidad', label: 'Privacidad' },
    { href: '/como-nos-financiamos', label: 'Cómo nos financiamos' },
  ];
  const GROUPS = [
    {
      href: '/categoria/grupo-a',
      label: 'Grupo A',
      categories: [
        { href: '/categoria/cat-a2', label: 'Cat A2' },
        { href: '/categoria/cat-a1', label: 'Cat A1' },
      ],
    },
    { href: '/categoria/grupo-b', label: 'Grupo B', categories: [] },
  ];
  const ABOUT = 'Comparamos precios para el mantenimiento de tu coche. No vendemos nada: compras en la tienda.';
  const footer = (groups: typeof GROUPS) =>
    renderToStaticMarkup(
      createElement(SiteFooter, {
        siteName: SITE,
        about: messages.Footer.about,
        categories: { label: messages.Footer.categoriesLabel, groups },
        info: { label: messages.Footer.infoLabel, links: LEGAL },
        copyright: `© 2027 ${SITE}`,
      }),
    );
  /** Each named navigation as [name, its links as [href, text]], in document order. */
  const navs = (html: string) =>
    [...html.matchAll(/<nav\b[^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/nav>/g)].map(([, name, body]) => [
      name,
      [...body.matchAll(/<a[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]),
    ]);
  const paragraphs = (html: string) => [...html.matchAll(/<p[\s>][^<]*<\/p>/g)].map(([p]) => text(p).trim());
  const LEGAL_NAV = ['Información del sitio', LEGAL.map((link) => [link.href, link.label])];

  it('draws the name, the line, every group with its categories in the order given, the legal links and the year, in that order', () => {
    const html = footer(GROUPS);
    expect(html).toMatch(/^<footer/);
    expect(navs(html)).toEqual([
      [
        'Categorías',
        [
          ['/categoria/grupo-a', 'Grupo A'],
          ['/categoria/cat-a2', 'Cat A2'],
          ['/categoria/cat-a1', 'Cat A1'],
          ['/categoria/grupo-b', 'Grupo B'],
        ],
      ],
      LEGAL_NAV,
    ]);
    // No link outside the two navigations: the site name is not one.
    expect(count(html, '<a ')).toBe(7);
    expect(text(html).replace(/\s+/g, ' ').trim()).toBe(
      `${SITE} ${ABOUT} Grupo A Cat A2 Cat A1 Grupo B Aviso legal Privacidad Cómo nos financiamos © 2027 ${SITE}`,
    );
  });

  it('draws a group with no category as its link alone, with no empty list', () => {
    const html = footer(GROUPS);
    // The list of groups, the list of Grupo A and the legal links.
    expect(count(html, '<ul')).toBe(3);
    expect(html).not.toMatch(/<ul[^>]*><\/ul>/);
  });

  it('with no public category draws no category navigation, and keeps the name, the line, the legal links and the year', () => {
    const html = footer([]);
    expect(navs(html)).toEqual([LEGAL_NAV]);
    expect(count(html, '<nav')).toBe(1);
    expect(count(html, '<ul')).toBe(1);
    expect(text(html).replace(/\s+/g, ' ').trim()).toBe(
      `${SITE} ${ABOUT} Aviso legal Privacidad Cómo nos financiamos © 2027 ${SITE}`,
    );
  });

  it.each([
    ['with groups', GROUPS],
    ['with none', []],
  ])('%s holds no heading, and the site\'s line is one of its three paragraphs, once', (_, groups) => {
    const html = footer(groups);
    expect(html).not.toMatch(/<h[1-6][\s>]|role="heading"/);
    expect(paragraphs(html)).toEqual([SITE, ABOUT, `© 2027 ${SITE}`]);
  });
});

// S20.3 (AC 64): the footer's year is the year in Europe/Madrid, as plain digits.
describe('yearInMadrid', () => {
  it.each([
    ['2026-12-31T22:59:59Z', '2026'],
    ['2026-12-31T23:30:00Z', '2027'],
    ['2027-07-01T12:00:00Z', '2027'],
  ])('%s is %s in Madrid', (instant, year) => {
    expect(yearInMadrid(new Date(instant))).toBe(year);
  });
});

describe('DemoNotice', () => {
  it('renders the text in a paragraph with role="note" and nothing interactive', () => {
    const html = renderToStaticMarkup(createElement(DemoNotice, { text: messages.DemoNotice.body }));
    expect(html).toMatch(/^<p[^>]*role="note"/);
    expect(html).toContain(messages.DemoNotice.body);
    expect(html).not.toMatch(/<(button|a|input)[\s>]/);
  });

  // S20.5 (AC 10 to 14, 56): with the short text the note holds the sentence (shown from 40rem) and a closed native
  // details whose summary is the short line and whose body is the sentence (below 40rem); no script.
  it('with the short text draws the sentence and a closed details folding it behind the short line', () => {
    expect(messages.DemoNotice.short).toBe('Datos de demostración: no son reales');
    const html = renderToStaticMarkup(
      createElement(DemoNotice, { text: messages.DemoNotice.body, short: messages.DemoNotice.short }),
    );
    expect(html).toMatch(/^<div[^>]*role="note"/);
    const details = html.match(/<details[^>]*>([\s\S]*)<\/details>/);
    expect(details).not.toBeNull();
    expect(details![0]).not.toMatch(/<details[^>]*\sopen/);
    expect(details![1]).toMatch(new RegExp(`<summary[^>]*>[\\s\\S]*${messages.DemoNotice.short}[\\s\\S]*</summary>`));
    expect(details![1]).toContain(messages.DemoNotice.body);
    // The sentence outside the fold, for 40rem and wider.
    expect(html.split(messages.DemoNotice.body)).toHaveLength(3);
    expect(html).not.toMatch(/<(button|a|input|script)[\s>]/);
  });
});
