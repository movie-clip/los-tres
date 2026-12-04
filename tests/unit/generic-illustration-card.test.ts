import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { GENERIC_ILLUSTRATION, toIllustrationKey } from '@/components/CategoryIllustration';
import { ProductCard, type ProductCardProps } from '@/components/ProductCard';

// S18.3 TT-5: a result card of a product in a new category, or directly in a group, draws the
// generic drawing in its aria-hidden box, never an empty box; the five keep their own.

const card = (categorySlug: string): ProductCardProps => ({
  href: '/producto/uno',
  title: 'Producto de prueba',
  brand: null,
  spec: null,
  priceFrom: null,
  price: '11,49 €',
  shopCount: '1 tienda',
  illustration: toIllustrationKey(categorySlug),
});

const render = (props: ProductCardProps) => renderToStaticMarkup(createElement(ProductCard, props));

const tileOf = (html: string): string => {
  const found = /<span[^>]*data-testid="card-tile"[^>]*>([\s\S]*?)<\/span>/.exec(html);
  expect(found, 'the card has its tile').not.toBeNull();
  return found![0];
};

describe('ProductCard drawing (S18.3 TT-5)', () => {
  it.each(['categoria-nueva', 'grupo-de-prueba'])(
    'draws the generic drawing for a product in %s, in the aria-hidden tile',
    (slug) => {
      const tile = tileOf(render(card(slug)));
      expect(tile).toContain('aria-hidden="true"');
      expect(tile.match(/<svg\b/g)).toHaveLength(1);
      expect(tile).toContain(`data-illustration="${GENERIC_ILLUSTRATION}"`);
    },
  );

  it('keeps the own drawing of one of the five', () => {
    const tile = tileOf(render(card('filtros-de-aire')));
    expect(tile).toContain('data-illustration="filtros-de-aire"');
    expect(tile).not.toContain('data-illustration="generic"');
  });

  it('keeps the title as the one link of the card with the generic drawing', () => {
    expect(render(card('categoria-nueva')).match(/<a\b/g)).toHaveLength(1);
  });
});
