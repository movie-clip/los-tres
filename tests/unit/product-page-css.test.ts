import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// S17.3 (US-17.3) ACs 37 to 40, 46: the stylesheet facts a markup test cannot see, read as text (the way
// category-filters-components.test.ts and product-card-tag-css.test.ts pin theirs): the oil layout exists only from
// 64rem and only with the card class, the line and the block heading use tokens, and the three files add no
// breakpoint the codebase did not already use. What the screens look like at 1024 and 1280 is the ux-review's.
// No colour literal, shadow, transition or token of their own is styles.test.ts's global scan.

const SRC = path.resolve(import.meta.dirname, '../../src');
// Comments out: a rule is found by its selector, and a size named in a comment is no size.
const read = (file: string) =>
  readFileSync(path.join(SRC, file), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

const PAGE = 'app/(public)/producto/[slug]/page.module.css';
const HERO = 'components/ProductHero.module.css';
const BLOCK = 'components/SimilarProducts.module.css';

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

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? cssFiles(full) : full.endsWith('.css') ? [full] : [];
  });
}

describe('the product page layout (AC 37, 39, 40)', () => {
  const css = read(PAGE);

  it('keeps one column at every width for the layout and the lead, exactly as the page was (AC 39, 40)', () => {
    for (const selector of ['.layout', '.lead']) {
      const body = ruleBody(css, selector);
      expect(body, selector).not.toBeNull();
      expect(body).toMatch(/display:\s*grid/);
      expect(body).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
      expect(body).toMatch(/gap:\s*var\(--space-2\)/);
    }
  });

  it('adds the card column only inside min-width 64rem, so below it nothing changes (AC 37, 39)', () => {
    expect(outsideMedia(css)).not.toMatch(/withCard|\.side\s*\{[^}]*grid-column/);
    const wide = mediaBlocks(css).filter(([condition]) => /min-width:\s*64rem/.test(condition));
    expect(wide).toHaveLength(1);
    const [, inner] = wide[0];
    expect(ruleBody(inner, '.withCard')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+20rem\s*;/);
    expect(ruleBody(inner, '.withCard')).toMatch(/align-items:\s*start/);
  });

  it('spans every child over both columns but the lead (column 1) and the card column (column 2), in DOM order (AC 37, 42)', () => {
    const [, inner] = mediaBlocks(css).filter(([condition]) => /min-width:\s*64rem/.test(condition))[0];
    expect(ruleBody(inner, '.withCard > *')).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(ruleBody(inner, '.withCard > .lead')).toMatch(/grid-column:\s*1\s*;/);
    expect(ruleBody(inner, '.withCard > .side')).toMatch(/grid-column:\s*2\s*;/);
    // No `order`: the visual order is the DOM order, so the tab order is the reading order (AC 42).
    expect(css).not.toMatch(/\border\s*:|grid-row|grid-area|flex-direction:\s*\w+-reverse/);
  });

  it('writes the 20rem card column once, as this page\'s own constant, and no other size literal (AC 46)', () => {
    expect(css.match(/\b20rem\b/g)).toHaveLength(1);
    const body = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const literals = body.match(/-?\d*\.?\d+(?:rem|px|em|vw|vh)\b/g) ?? [];
    expect([...new Set(literals)].sort()).toEqual(['20rem', '64rem']);
  });
});

describe('the hero stacks beside the card only from 64rem and only with the hook (AC 38, 39)', () => {
  const css = read(HERO);

  it('has every .stackOnWide rule inside one min-width 64rem block, so below it the hero is as shipped', () => {
    expect(outsideMedia(css)).not.toContain('stackOnWide');
    const wide = mediaBlocks(css).filter(([, inner]) => inner.includes('stackOnWide'));
    expect(wide).toHaveLength(1);
    expect(wide[0][0]).toMatch(/^\(min-width:\s*64rem\)$/);
  });

  it('puts the hero back to one column with the summary under the head and a hairline, in tokens (AC 38)', () => {
    const [, inner] = mediaBlocks(css).filter(([, text]) => text.includes('stackOnWide'))[0];
    expect(ruleBody(inner, '.stackOnWide')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
    const summary = ruleBody(inner, '.stackOnWide .summary') ?? '';
    expect(summary).toMatch(/border-top:\s*1px solid var\(--color-border\)/);
    expect(summary).toMatch(/border-left:\s*none/);
    expect(summary).not.toMatch(/#|rgb|hsl/);
  });
});

describe('the summary line and the block heading use the existing tokens only (AC 10, 46)', () => {
  it('draws the line at --text-sm, weight --weight-medium, in the body text colour, with no fill and no border', () => {
    const body = ruleBody(read(HERO), '.summary .shopLine');
    expect(body).not.toBeNull();
    expect(body).toMatch(/color:\s*var\(--color-text\)/);
    expect(body).toMatch(/font-size:\s*var\(--text-sm\)/);
    expect(body).toMatch(/font-weight:\s*var\(--weight-medium\)/);
    expect(body).not.toMatch(/background|border|box-shadow|text-decoration/);
    // The one colour declaration is the body text colour: no colour of its own.
    expect(body?.match(/(?:^|[\s;])color:\s*([^;]+);/g)?.map((declaration) => declaration.replace(/^[\s;]*color:\s*/, ''))).toEqual(['var(--color-text);']);
  });

  it('draws the block heading in the body text colour at --text-lg, bold, outside any bordered container', () => {
    const css = read(BLOCK);
    const body = ruleBody(css, '.heading');
    expect(body).toMatch(/color:\s*var\(--color-text\)/);
    expect(body).toMatch(/font-size:\s*var\(--text-lg\)/);
    expect(body).toMatch(/font-weight:\s*var\(--weight-bold\)/);
    expect(css).not.toMatch(/border|background|@media/);
  });
});

describe('no new breakpoint (AC 46, D-24)', () => {
  it('uses only media conditions that other stylesheets of the codebase already use', () => {
    const own = new Set([PAGE, HERO, BLOCK].map((file) => path.join(SRC, file)));
    const used = new Set(
      cssFiles(SRC)
        .filter((file) => !own.has(file))
        .flatMap((file) => mediaBlocks(readFileSync(file, 'utf8')).map(([condition]) => condition)),
    );
    expect(used.size).toBeGreaterThan(3);
    for (const file of [PAGE, HERO, BLOCK]) {
      for (const [condition] of mediaBlocks(read(file))) expect(used.has(condition), `${file}: ${condition}`).toBe(true);
    }
    // The two the story names are among them: the 64rem of the category page and the hero's own 52rem.
    expect(used.has('(min-width: 64rem)')).toBe(true);
    expect(used.has('(min-width: 52rem)')).toBe(true);
  });
});
