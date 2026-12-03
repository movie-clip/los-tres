import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// CR-1 of run 2026-12-03-436-result-row-tags (11-ux-review F1): an engine-oil tag was
// clipped at the card edge between 225 and 315 px because `.tag` was `white-space: nowrap`.
// The fix is `.tag { max-width: 100%; overflow-wrap: anywhere }` with no nowrap on any rule
// that styles `.tag`, so a tag wider than its column wraps its own text. A stylesheet fact
// no markup render can see, pinned as CSS text.

const cssPath = path.join(process.cwd(), 'src/components/ProductCard.module.css');

const strip = (css: string) => css.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

type Rule = { selectors: string[]; body: string };

/** Every `selector { body }` block with no brace inside, at any depth (media blocks included). */
function rulesOf(css: string): Rule[] {
  return [...strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: match[1].split(',').map((selector) => selector.trim()),
    body: match[2],
  }));
}

/** Rules whose selector has the class `.tag` (not `.tags`) in it. */
const tagRules = (css: string) =>
  rulesOf(css).filter((rule) => rule.selectors.some((selector) => /\.tag(?![\w-])/.test(selector)));

function tagProblems(css: string): string[] {
  const problems: string[] = [];
  const rules = tagRules(css);
  const own = rules.find((rule) => rule.selectors.length === 1 && rule.selectors[0] === '.tag');
  if (!own) {
    problems.push('no stand-alone `.tag` rule');
  } else if (!/max-width:\s*100%/.test(own.body)) {
    problems.push('the `.tag` rule has no `max-width: 100%`');
  }
  for (const rule of rules) {
    if (/white-space:\s*nowrap/.test(rule.body)) {
      problems.push(`\`${rule.selectors.join(', ')}\` sets \`white-space: nowrap\``);
    }
  }
  return problems;
}

describe('the engine-oil result-row tag wraps instead of clipping (CR-1, D-37)', () => {
  const css = readFileSync(cssPath, 'utf8').replaceAll('\r\n', '\n');

  it('finds the tag rules it guards, so it cannot go vacuous', () => {
    const rules = tagRules(css);
    expect(rules.length).toBeGreaterThanOrEqual(2);
    expect(rules.some((rule) => rule.selectors.length === 1 && rule.selectors[0] === '.tag')).toBe(true);
    expect(rules.some((rule) => rule.selectors.includes('.shops') && rule.selectors.includes('.tag'))).toBe(true);
  });

  it('has `.tag` with max-width: 100% and no rule that styles it sets white-space: nowrap', () => {
    expect(tagProblems(css)).toEqual([]);
  });

  describe('fails on a stylesheet that regresses (non-vacuity, in memory)', () => {
    it('loses max-width: 100% on .tag', () => {
      const mutated = css.replace(/(\*\/\n\.tag \{[^}]*?)max-width:\s*100%;/, '$1');
      expect(mutated).not.toBe(css);
      expect(tagProblems(mutated)).toContain('the `.tag` rule has no `max-width: 100%`');
    });

    it('regains white-space: nowrap on .tag', () => {
      const mutated = css.replace(/(\*\/\n\.tag \{)/, '$1\n  white-space: nowrap;');
      expect(mutated).not.toBe(css);
      expect(tagProblems(mutated)).toContain('`.tag` sets `white-space: nowrap`');
    });

    it('regains white-space: nowrap on the shared .shops, .tag rule', () => {
      const mutated = css.replace(/(\.shops,\n\.tag \{)/, '$1\n  white-space: nowrap;');
      expect(mutated).not.toBe(css);
      expect(tagProblems(mutated)).toContain('`.shops, .tag` sets `white-space: nowrap`');
    });

    it('regains white-space: nowrap on .tag inside a media block', () => {
      const mutated = `${css}\n@media (max-width: 14rem) {\n  .tags .tag {\n    white-space: nowrap;\n  }\n}\n`;
      expect(tagProblems(mutated)).toContain('`.tags .tag` sets `white-space: nowrap`');
    });

    it('drops the .tag rule altogether', () => {
      const mutated = css.replace(/\*\/\n\.tag \{[^}]*\}/, '*/');
      expect(tagProblems(mutated)).toContain('no stand-alone `.tag` rule');
    });

    it('does not mistake a nowrap on .tags (the list) or on another chip for the tag', () => {
      const other = `${css}\n.tags {\n  white-space: nowrap;\n}\n`;
      expect(tagProblems(other)).toEqual([]);
    });
  });
});
