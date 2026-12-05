import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import {
  CategoryIllustration,
  GENERIC_ILLUSTRATION,
  ILLUSTRATION_KEYS,
  illustrationLabelKey,
  toIllustrationKey,
  type IllustrationKey,
} from '@/components/CategoryIllustration';

import messages from '../../messages/es-ES.json';

// S11.2 O1: all five drawings, fuel included, are checked here because the demo
// catalogue shows no fuel-filter product on screen. S18.3 (TT-3, TT-4): every other
// slug, a group or a new category, gets the one generic drawing, the nut.

const FIVE = [
  'aceite-de-motor',
  'filtros-de-aceite',
  'filtros-de-aire',
  'filtros-de-combustible',
  'filtros-de-habitaculo',
] as const;

const ALL: IllustrationKey[] = [...ILLUSTRATION_KEYS, GENERIC_ILLUSTRATION];

const render = (key: IllustrationKey) =>
  renderToStaticMarkup(createElement(CategoryIllustration, { illustration: key }));

describe('CategoryIllustration', () => {
  it('has a drawing of its own for exactly the five categories of ruling 4', () => {
    expect([...ILLUSTRATION_KEYS]).toEqual([...FIVE]);
  });

  describe.each(ALL)('%s', (key) => {
    const html = render(key);

    it('is one decorative 120 x 120 svg', () => {
      expect(html.match(/<svg\b/g)).toHaveLength(1);
      expect(html).toContain('viewBox="0 0 120 120"');
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('focusable="false"');
      expect(html).toContain('data-testid="category-illustration"');
      expect(html).not.toMatch(/<svg[^>]*\s(width|height)=/);
    });

    it('carries its own key as the invisible test marker', () => {
      expect(html).toContain(`data-illustration="${key}"`);
    });

    it('draws at least one shape', () => {
      expect(html).toMatch(/<(rect|path|circle|ellipse|line|polygon|polyline)\b/);
    });

    it('carries no colour, gradient, opacity, transform, text or inline style: CSS Modules paint it', () => {
      expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb|hsl|gradient|opacity|transform|style=/i);
      expect(html).not.toMatch(/\b(fill|stroke)="/);
      expect(html).not.toMatch(/<text\b/);
    });
  });

  it('draws six different pictures: the five and the generic one', () => {
    expect(new Set(ALL.map(render)).size).toBe(6);
  });

  it('draws the generic one as a nut: a hexagon, a ring and a hole', () => {
    const html = render(GENERIC_ILLUSTRATION);
    expect(html.match(/<polygon\b/g)).toHaveLength(1);
    expect(html.match(/<circle\b/g)).toHaveLength(2);
    expect(html).not.toMatch(/<(rect|path|polyline)\b/);
  });
});

describe('toIllustrationKey (TT-3)', () => {
  it.each(FIVE)('returns %s unchanged', (key) => {
    expect(toIllustrationKey(key)).toBe(key);
  });

  it.each([
    ['mantenimiento-del-coche'],
    ['grupo-de-prueba'],
    ['categoria-nueva'],
    [''],
    ['Filtros-De-Aire'],
    ['filtros-de-aire '],
  ])('returns the generic drawing for %j, never null and never throwing', (slug) => {
    expect(toIllustrationKey(slug)).toBe(GENERIC_ILLUSTRATION);
  });

  it('names the generic drawing "generic"', () => {
    expect(GENERIC_ILLUSTRATION).toBe('generic');
  });
});

describe('illustrationLabelKey (TT-4)', () => {
  const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Product' } as never) as unknown as (
    key: string,
  ) => string;

  it.each([
    ['aceite-de-motor', 'Ilustración de un bidón de aceite de motor. No es una foto del producto.'],
    ['filtros-de-aceite', 'Ilustración de un filtro de aceite. No es una foto del producto.'],
    ['filtros-de-aire', 'Ilustración de un filtro de aire. No es una foto del producto.'],
    ['filtros-de-combustible', 'Ilustración de un filtro de combustible. No es una foto del producto.'],
    ['filtros-de-habitaculo', 'Ilustración de un filtro de habitáculo. No es una foto del producto.'],
  ] as const)('keeps the label of %s', (key, label) => {
    expect(t(illustrationLabelKey(key))).toBe(label);
  });

  it('labels the generic drawing as an illustration, not a photo (AC 47)', () => {
    expect(t(illustrationLabelKey(GENERIC_ILLUSTRATION))).toBe(
      'Ilustración genérica. No es una foto del producto.',
    );
  });

  it('never says the image is missing', () => {
    for (const key of ALL) {
      expect(t(illustrationLabelKey(key))).not.toMatch(/no disponible/);
    }
  });
});
