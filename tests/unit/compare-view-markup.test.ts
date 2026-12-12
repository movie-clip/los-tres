import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { CompareColumnHead } from '@/components/CompareView';
import { compareStrings, type CompareTranslator } from '@/components/compare-copy';
import type { CompareRecord } from '@/components/compare-view';

import messages from '../../messages/es-ES.json';

// S19.7 test target 12 (04-design § Client and server split, AC 43, 44): "Ir ↗" in a column head is a plain /go
// anchor with the card's attributes, named "Ir a {shop}". The head is the hook-free part of the view.

const strings = compareStrings(
  createTranslator({ locale: 'es-ES', messages, namespace: 'Compare' }) as unknown as CompareTranslator,
);

const RECORD: CompareRecord = {
  slug: 'castrol-5w30-4',
  title: 'Castrol Edge 5W-30 {shop}',
  brand: 'Castrol',
  illustration: 'aceite-de-motor',
  priceCents: 2595,
  priceText: '25,95 €',
  shopName: 'Tienda Uno',
  goHref: '/go/42',
  shopCount: 2,
  shopCountText: '2 tiendas',
  oil: null,
};

function head(removable: boolean): string {
  return renderToStaticMarkup(
    createElement('table', null,
      createElement('thead', null,
        createElement('tr', null,
          createElement(CompareColumnHead, {
            record: RECORD,
            strings: strings.view,
            productHref: '/producto/{slug}?coche=seat-leon',
            removable,
            onRemove: () => {},
          }),
        ),
      ),
    ),
  );
}

const anchors = (html: string) => html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
const text = (html: string) => html.replace(/<[^>]+>/g, '');

describe('the column head of "Cara a cara" (S19.7 test target 12)', () => {
  it('draws "Ir ↗" as a plain /go anchor, sponsored nofollow, no target, no button role, named "Ir a {shop}"', () => {
    const go = anchors(head(false)).find((a) => /data-testid="compare-go"/.test(a));
    expect(go).toBeDefined();
    expect(attr(go!, 'href')).toBe('/go/42');
    expect(attr(go!, 'rel')).toBe('sponsored nofollow');
    expect(go).not.toMatch(/\starget=|noreferrer|referrerpolicy|role=|coche/);
    expect(attr(go!, 'aria-label')).toBe('Ir a Tienda Uno');
    expect(text(go!)).toBe('Ir\u00a0↗');
  });

  it('links the name to the product page with the car, filling the slug once', () => {
    const name = anchors(head(false)).find((a) => !/compare-go/.test(a));
    expect(attr(name!, 'href')).toBe('/producto/castrol-5w30-4?coche=seat-leon');
    expect(text(name!)).toBe('Castrol Edge 5W-30 {shop}');
  });

  it('draws "Quitar" only when three are picked', () => {
    expect(head(false)).not.toMatch(/compare-remove/);
    const html = head(true);
    expect(html).toMatch(/<button[^>]*data-testid="compare-remove"/);
    expect(html).toMatch(/aria-label="Quitar Castrol Edge 5W-30 \{shop\} de la comparación"/);
  });
});
