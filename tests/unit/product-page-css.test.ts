import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// S19.13 T19.13.2 (ACs 1 to 5, 15, 55): the stylesheet facts a markup test cannot see, read as text (the way
// category-filters-components.test.ts and product-card-tag-css.test.ts pin theirs): two columns above 56.25rem and
// one at and below it, the card sticky only in two columns and never taller than the window, the facts in their
// wide form or behind the disclosure by range, and no breakpoint but the one the owner approved (D-3, U1). What the
// screens look like is the ux-review's. No colour literal, shadow, transition or unknown token: styles.test.ts.

const SRC = path.resolve(import.meta.dirname, '../../src');
// Comments out: a rule is found by its selector, and a size named in a comment is no size.
const read = (file: string) =>
  readFileSync(path.join(SRC, file), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

const PAGE = 'app/(public)/producto/[slug]/page.module.css';
const HERO = 'components/ProductHero.module.css';
const BLOCK = 'components/SimilarProducts.module.css';
const NARROW = '(max-width: 56.25rem)';

/** The body of the rule whose selector is exactly `selector`, among the rules at the top level of `css`; null when none. */
function ruleBody(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>:]/g, '\\$&');
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^{}]*)\\}`).exec(css);
  return match === null ? null : match[1];
}

/** Every `@media` block as [condition, its inner text], at the top level. */
function mediaBlocks(css: string): [string, string][] {
  const found: [string, string][] = [];
  const open = /@media\s*([^{]+)\{/g;
  let hit: RegExpExecArray | null;
  while ((hit = open.exec(css)) !== null) {
    let depth = 1;
    let at = open.lastIndex;
    while (depth > 0 && at < css.length) {
      if (css[at] === '{') depth += 1;
      if (css[at] === '}') depth -= 1;
      at += 1;
    }
    found.push([hit[1].trim(), css.slice(open.lastIndex, at - 1)]);
    open.lastIndex = at;
  }
  return found;
}

/** The css with every `@media` block removed: what applies at every width. */
const outsideMedia = (css: string) => {
  let rest = css;
  for (const [condition, inner] of mediaBlocks(css)) rest = rest.replace(`@media ${condition} {${inner}}`, '');
  return rest;
};

/** The inner text of the one block of `condition`; fails when there is not exactly one. */
function onlyBlock(css: string, condition: string): string {
  const blocks = mediaBlocks(css).filter(([found]) => found === condition);
  expect(blocks, condition).toHaveLength(1);
  return blocks[0][1];
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? cssFiles(full) : full.endsWith('.css') ? [full] : [];
  });
}

describe('the product page columns (AC 1 to 5)', () => {
  const css = read(PAGE);

  it('is two columns by default: the 20rem card beside the shops, --space-3 apart, top aligned (AC 1)', () => {
    const body = ruleBody(outsideMedia(css), '.columns') ?? '';
    expect(body).toMatch(/display:\s*grid/);
    expect(body).toMatch(/grid-template-columns:\s*20rem\s+minmax\(0,\s*1fr\)\s*;/);
    expect(body).toMatch(/gap:\s*var\(--space-3\)/);
    expect(body).toMatch(/align-items:\s*start/);
  });

  it('is one column at 56.25rem and narrower, the card first by DOM order (AC 3, 4)', () => {
    const inner = onlyBlock(css, NARROW);
    expect(ruleBody(inner, '.columns')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
    // No `order` or placement: the visual order is the DOM order, card then shops, so the tab order is the reading order.
    expect(css).not.toMatch(/\border\s*:|grid-row|grid-area|grid-column|flex-direction:\s*\w+-reverse/);
  });

  it('keeps the card in view in two columns, and is its own stuck-state container (AC 2)', () => {
    const body = ruleBody(outsideMedia(css), '.card') ?? '';
    expect(body).toMatch(/position:\s*sticky/);
    expect(body).toMatch(/top:\s*1rem/);
    expect(body).toMatch(/container-type:\s*scroll-state/);
    // CR-2 (12-ux-review S-2, D-15): no cap on the card itself, so a card that cannot stick is as tall as its content.
    expect(body).not.toMatch(/max-height|overflow/);
  });

  it('caps the card at the window with an inner scroll only while it is stuck (CR-2, D-15)', () => {
    const blocks = [...css.matchAll(/@container\s+([^{]+)\{([^{}]*\{[^{}]*\})\s*\}/g)];
    expect(blocks).toHaveLength(1);
    expect(blocks[0][1].trim()).toBe('scroll-state(stuck: top)');
    const capped = ruleBody(blocks[0][2], '.card > section') ?? '';
    expect(capped).toMatch(/max-height:\s*calc\(100dvh - 2rem\)/);
    expect(capped).toMatch(/overflow-y:\s*auto/);
    // The cap appears nowhere else in the sheet.
    expect(css.match(/max-height/g)).toHaveLength(1);
    expect(css.match(/overflow-y/g)).toHaveLength(1);
  });

  it('lets the card scroll with the page in one column, where it never sticks (AC 5)', () => {
    const body = ruleBody(onlyBlock(css, NARROW), '.card') ?? '';
    expect(body).toMatch(/position:\s*static/);
  });

  it('keeps the blocks under the breadcrumb a step apart in one full-width stack', () => {
    const body = ruleBody(css, '.stack') ?? '';
    expect(body).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
    expect(body).toMatch(/gap:\s*var\(--space-2\)/);
  });

  it('writes the 20rem column once and no size literal but the column, the sticky offsets and the breakpoint', () => {
    expect(css.match(/\b20rem\b/g)).toHaveLength(1);
    const literals = css.match(/-?\d*\.?\d+(?:rem|px|em|vw|vh|dvh)\b/g) ?? [];
    expect([...new Set(literals)].sort()).toEqual(['100dvh', '1rem', '20rem', '2rem', '56.25rem']);
  });
});

describe('the card\'s two forms of the facts (AC 15, D-8)', () => {
  const css = read(HERO);

  it('shows the wide list and hides the disclosure by default', () => {
    const wide = outsideMedia(css);
    expect(ruleBody(wide, '.facts')).not.toMatch(/display:\s*none/);
    expect(ruleBody(wide, '.disclosure')).toMatch(/display:\s*none/);
  });

  it('hides the wide list and shows the disclosure at 56.25rem and narrower, with the small image beside the text', () => {
    const inner = onlyBlock(css, NARROW);
    expect(ruleBody(inner, '.facts')).toMatch(/display:\s*none/);
    expect(ruleBody(inner, '.disclosure')).toMatch(/display:\s*block/);
    expect(ruleBody(inner, '.head')).toMatch(/grid-template-columns:\s*5rem\s+minmax\(0,\s*1fr\)/);
  });

  it('swaps the two disclosure labels by its open state, with no script', () => {
    expect(css).toMatch(/\.disclosure\[open\] \.showLabel,\s*\.disclosure:not\(\[open\]\) \.hideLabel \{\s*display: none;\s*\}/);
  });

  it('draws the compatible tag in green on its own tint and the per-litre tag in the price colour (AC 55)', () => {
    const fits = ruleBody(css, '.fits') ?? '';
    expect(fits).toMatch(/background:\s*var\(--color-success-bg\)/);
    expect(fits).toMatch(/color:\s*var\(--color-success\)/);
    expect(ruleBody(css, '.priceTag')).toMatch(/color:\s*var\(--color-price\)/);
  });
});

describe('the similar block heading uses the existing tokens only (S17.3 AC 46)', () => {
  it('draws the block heading in the body text colour at --text-lg, bold, outside any bordered container', () => {
    const css = read(BLOCK);
    const body = ruleBody(css, '.heading');
    expect(body).toMatch(/color:\s*var\(--color-text\)/);
    expect(body).toMatch(/font-size:\s*var\(--text-lg\)/);
    expect(body).toMatch(/font-weight:\s*var\(--weight-bold\)/);
    expect(css).not.toMatch(/border|background|@media/);
  });
});

// US-20.7 ACs 22 to 26 (D-5): the product page's breadcrumb draws the chevron at the end of the crumb before it and
// hides the current crumb on a phone, under its own class only; the category page's leading chevron is unchanged.
describe('the breadcrumb\'s trailing-separator variant (US-20.7 ACs 22 to 26)', () => {
  const css = read('components/Breadcrumb.module.css');
  const allRules = (text: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]] as const);

  it('keeps the leading chevron rule of the category page as it was', () => {
    const body = ruleBody(outsideMedia(css), '.item + .item::before') ?? '';
    expect(body).toMatch(/content:\s*''/);
    expect(body).toMatch(/clip-path:\s*polygon\(0 0, 100% 50%, 0 100%, 0 80%, 60% 50%, 0 20%\)/);
  });

  it('draws the chevron after every crumb but the last, with the same shape, and not before, under the variant only', () => {
    const wide = outsideMedia(css);
    expect(ruleBody(wide, '.trailing .item + .item::before')).toMatch(/content:\s*none/);
    const after = ruleBody(wide, '.trailing .item:not(:last-child)::after') ?? '';
    expect(after).toMatch(/clip-path:\s*polygon\(0 0, 100% 50%, 0 100%, 0 80%, 60% 50%, 0 20%\)/);
    expect(after).toMatch(/background:\s*var\(--color-muted\)/);
  });

  it('hides the current crumb visually on a phone, not with display none, and drops the chevron before it', () => {
    const phone = onlyBlock(css, '(max-width: 40rem)');
    const hidden = ruleBody(phone, '.trailing .item:has(> .current)') ?? '';
    expect(hidden).toMatch(/position:\s*absolute/);
    expect(hidden).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(hidden).not.toMatch(/display:\s*none/);
    expect(ruleBody(phone, '.trailing .item:has(+ .item > .current)::after')).toMatch(/content:\s*none/);
  });

  // S20.5 (AC 14, 20): the category pages' back-link form adds rules under its own class `.back`, which the product
  // page never gets, so the product page's breadcrumb is still shaped by the base rules and `.trailing` alone.
  it('scopes every new rule to a variant class: `.trailing` (product page) or `.back` (category pages, S20.5)', () => {
    const before = ['.nav', '.list', '.item', '.item + .item::before', '.link', '.link:hover', '.link:active', '.link:focus-visible', '.current'];
    const scoped = (part: string) => part.startsWith('.trailing ') || part === '.back' || part.startsWith('.back ');
    for (const [selector] of allRules(css)) {
      if (!before.includes(selector)) expect(selector.split(',').every((part) => scoped(part.trim())), selector).toBe(true);
    }
  });
});

describe('one new breakpoint, 56.25rem (D-3, U1)', () => {
  it('uses only media conditions that other stylesheets already use, plus the approved max-width 56.25rem', () => {
    const own = new Set([PAGE, HERO, BLOCK].map((file) => path.join(SRC, file)));
    const used = new Set(
      cssFiles(SRC)
        .filter((file) => !own.has(file))
        .flatMap((file) => mediaBlocks(readFileSync(file, 'utf8')).map(([condition]) => condition)),
    );
    expect(used.size).toBeGreaterThan(3);
    for (const file of [PAGE, HERO, BLOCK]) {
      for (const [condition] of mediaBlocks(read(file))) {
        expect(used.has(condition) || condition === NARROW, `${file}: ${condition}`).toBe(true);
      }
    }
    // Desktop first: no min-width partner of the new value.
    for (const file of [PAGE, HERO]) expect(read(file)).not.toMatch(/min-width:\s*56\.\d+rem/);
  });
});
