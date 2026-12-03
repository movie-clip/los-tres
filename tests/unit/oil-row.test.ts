import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { oilRowTags, perLitreCopy, type OilRowFormat, type OilRowTranslator } from '@/components/oil-row-copy';
import { FIXED_CATEGORY_TREE } from '@/db/category-tree';
import { toOilRow, type OilRow } from '@/server/catalogue/oil-row';
import { ACEA_SEQUENCES, ENGINE_OIL_CATEGORY, formatVolumeMl } from '@/server/category-attributes';
import { formatEuroCents } from '@/server/money';

import messages from '../../messages/es-ES.json';

// S17.2 (US-17.2) ACs 1 to 6, 9, 11, 14, 15 and 52: the pure data and copy of an engine-oil row. `toOilRow` is the
// server's decision (what a row holds, and that it holds it for aceite-de-motor only); `oilRowTags` and
// `perLitreCopy` make the finished strings the card draws, with the real es-ES message file and the two real
// formatters, so a key renamed in either place or a second writer of a volume fails here. The markup of the card is
// category-components.test.ts; the order of the rows is integration/category-per-litre.test.ts. No database.

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Category' }) as unknown as OilRowTranslator;
const format: OilRowFormat = { euros: formatEuroCents, volume: formatVolumeMl };
const NBSP = ' ';

type Held = { viscosity: string | null; volumeMl: number | null; acea: string[] | null };
const NONE: Held = { viscosity: null, volumeMl: null, acea: null };
const held = (over: Partial<Held> = {}): Held => ({ ...NONE, ...over });

/** An OilRow as the loader would give it; the figure is not what these cases are about unless they say so. */
const oil = (over: Partial<OilRow> = {}): OilRow => ({ viscosity: null, volumeMl: null, acea: null, pricePerLitreCents: null, ...over });

describe('toOilRow: what an engine-oil row holds (AC 1, 6, 11, 15)', () => {
  it('is null for every category but aceite-de-motor, whatever is stored (A-4, AC 6)', () => {
    const slugs = [
      FIXED_CATEGORY_TREE.slug,
      ...FIXED_CATEGORY_TREE.children.map((child) => child.slug).filter((slug) => slug !== ENGINE_OIL_CATEGORY),
      'una-categoria-hija-de-prueba',
    ];
    expect(slugs.length).toBeGreaterThan(4);
    for (const slug of slugs) {
      expect(toOilRow(slug, 2949, held({ viscosity: '5W-30', volumeMl: 4000, acea: ['C3'] })), slug).toBeNull();
    }
  });

  it('carries the three held attributes and the per-litre of the row price for aceite-de-motor', () => {
    expect(toOilRow(ENGINE_OIL_CATEGORY, 2949, held({ viscosity: '5W-30', volumeMl: 4000, acea: ['C3'] }))).toEqual({
      viscosity: '5W-30',
      volumeMl: 4000,
      acea: ['C3'],
      pricePerLitreCents: 737,
    });
  });

  it('divides the price it is given, so a dearer lowest price gives a dearer figure (AC 11)', () => {
    const at = (price: number) => toOilRow(ENGINE_OIL_CATEGORY, price, held({ volumeMl: 4000 }))?.pricePerLitreCents;
    expect(at(2949)).toBe(737);
    expect(at(3339)).toBe(835);
  });

  it('has no figure and no other value when the product holds no volume: no estimate (AC 15)', () => {
    expect(toOilRow(ENGINE_OIL_CATEGORY, 2949, held({ viscosity: '10W-40' }))).toEqual({
      viscosity: '10W-40',
      volumeMl: null,
      acea: null,
      pricePerLitreCents: null,
    });
  });

  it('is a row of four nulls, not null, for an oil holding none of the three (AC 5)', () => {
    expect(toOilRow(ENGINE_OIL_CATEGORY, 2949, held())).toEqual({ viscosity: null, volumeMl: null, acea: null, pricePerLitreCents: null });
  });

  it('keeps the ACEA tokens as held, in order, and filters what the closed set does not name', () => {
    const tokens = ACEA_SEQUENCES.map((sequence) => sequence.token);
    expect(toOilRow(ENGINE_OIL_CATEGORY, 1000, held({ acea: [tokens[2], tokens[0]] }))?.acea).toEqual([tokens[2], tokens[0]]);
    expect(toOilRow(ENGINE_OIL_CATEGORY, 1000, held({ acea: ['Z9', tokens[1], 'x'] }))?.acea).toEqual([tokens[1]]);
  });

  it.each([
    ['an empty array', []],
    ['only values outside the set', ['Z9', 'E4']],
    ['null', null],
  ])('treats %s as no ACEA at all, never an empty list', (_name, acea) => {
    expect(toOilRow(ENGINE_OIL_CATEGORY, 1000, held({ acea }))?.acea).toBeNull();
  });

  it('treats a stored viscosity outside the closed set as not held', () => {
    expect(toOilRow(ENGINE_OIL_CATEGORY, 1000, held({ viscosity: '99W-999' }))?.viscosity).toBeNull();
    expect(toOilRow(ENGINE_OIL_CATEGORY, 1000, held({ viscosity: '5w-30' }))?.viscosity).toBeNull();
  });

  it('does not change what it was given', () => {
    const given = held({ viscosity: '5W-30', acea: ['C3', 'Z9'] });
    toOilRow(ENGINE_OIL_CATEGORY, 1000, given);
    expect(given.acea).toEqual(['C3', 'Z9']);
  });
});

describe('oilRowTags: the tag line of a row (AC 1 to 5, 9)', () => {
  const tokens = ACEA_SEQUENCES.map((sequence) => sequence.token);

  it('is null for a row that is not an engine oil, and for an oil holding none of the three (AC 5, 6)', () => {
    expect(oilRowTags(t, null, format)).toBeNull();
    expect(oilRowTags(t, oil(), format)).toBeNull();
  });

  it('writes viscosity, volume and ACEA, in that order, as finished text, under the list name "Características" (AC 1, 2, 9)', () => {
    const tags = oilRowTags(t, oil({ viscosity: '5W-30', volumeMl: 4000, acea: ['A3/B4', 'C2'] as OilRow['acea'], pricePerLitreCents: 737 }), format);
    expect(tags?.label).toBe(messages.Category.tagsLabel);
    expect(tags?.label).toBe('Características');
    expect(tags?.items).toEqual([
      { key: 'viscosity', text: '5W-30', more: null },
      { key: 'volume', text: `4${NBSP}L`, more: null },
      { key: 'acea', text: 'ACEA A3/B4, C2', more: null },
    ]);
  });

  it.each<[string, Partial<OilRow>, string[]]>([
    ['viscosity alone', { viscosity: '0W-20' }, ['viscosity']],
    ['volume alone', { volumeMl: 1000 }, ['volume']],
    ['ACEA alone', { acea: ['C5'] as OilRow['acea'] }, ['acea']],
    ['viscosity and volume', { viscosity: '5W-30', volumeMl: 4500 }, ['viscosity', 'volume']],
    ['viscosity and ACEA', { viscosity: '5W-30', acea: ['C3'] as OilRow['acea'] }, ['viscosity', 'acea']],
    ['volume and ACEA', { volumeMl: 5000, acea: ['C3'] as OilRow['acea'] }, ['volume', 'acea']],
  ])('an absent attribute leaves no placeholder, chip, dash or gap: %s', (_name, held_, keys) => {
    const tags = oilRowTags(t, oil(held_), format);
    expect(tags?.items.map((item) => item.key)).toEqual(keys);
    for (const item of tags?.items ?? []) {
      expect(item.text.trim()).not.toBe('');
      expect(item.text).not.toMatch(/null|undefined|—|–|^-$|n\/d/);
    }
  });

  it('never carries the oil type or the approvals, whatever the oil holds (AC 4)', () => {
    const tags = oilRowTags(t, oil({ viscosity: '5W-30', volumeMl: 4000, acea: ['C3'] as OilRow['acea'] }), format);
    expect(tags?.items.map((item) => item.key).every((key) => ['viscosity', 'volume', 'acea'].includes(key))).toBe(true);
    expect(JSON.stringify(tags)).not.toMatch(/synthetic|mineral|Sintético|Mineral|Homologación|approvals|oilType/);
  });

  it('writes the volume through the one formatter: "4,5 L" with a non-breaking space, a capital L (AC 21)', () => {
    const tag = oilRowTags(t, oil({ volumeMl: 4500 }), format)?.items[0];
    expect(tag?.text).toBe(`4,5${NBSP}L`);
    expect(tag?.text).toBe(formatVolumeMl(4500));
  });

  describe('the ACEA tag: the first three tokens, then "+N" (AC 2, 3, 9)', () => {
    const aceaOf = (...picked: string[]) => oilRowTags(t, oil({ acea: picked as OilRow['acea'] }), format)?.items[0];

    it('writes one token', () => {
      expect(aceaOf('C3')).toEqual({ key: 'acea', text: 'ACEA C3', more: null });
    });

    it('writes three tokens joined by ", " with no "+N"', () => {
      expect(aceaOf('A3/B4', 'A5/B5', 'C2')).toEqual({ key: 'acea', text: 'ACEA A3/B4, A5/B5, C2', more: null });
    });

    it('writes four tokens as the first three and "+1", with the singular spoken twin', () => {
      expect(aceaOf('A3/B4', 'A5/B5', 'C2', 'C3')).toEqual({
        key: 'acea',
        text: 'ACEA A3/B4, A5/B5, C2',
        more: { text: '+1', spoken: 'y 1 norma más' },
      });
    });

    it('writes the five tokens of the story as "ACEA A3/B4, A5/B5, C2" and "+2", with the plural spoken twin', () => {
      expect(aceaOf('A3/B4', 'A5/B5', 'C2', 'C3', 'C4')).toEqual({
        key: 'acea',
        text: 'ACEA A3/B4, A5/B5, C2',
        more: { text: '+2', spoken: 'y 2 normas más' },
      });
    });

    it('counts every token beyond the three: all twelve of the closed set read "+9"', () => {
      expect(tokens).toHaveLength(12);
      const tag = aceaOf(...tokens);
      expect(tag?.text).toBe(`ACEA ${tokens.slice(0, 3).join(', ')}`);
      expect(tag?.more).toEqual({ text: '+9', spoken: 'y 9 normas más' });
    });

    it('puts the "+N" in no other tag', () => {
      const tags = oilRowTags(t, oil({ viscosity: '5W-30', volumeMl: 4000, acea: tokens.slice(0, 5) as OilRow['acea'] }), format);
      expect(tags?.items.map((item) => item.more !== null)).toEqual([false, false, true]);
    });
  });
});

describe('perLitreCopy: the figure and its spoken twin (AC 14, 15)', () => {
  it('is null when there is no figure, so the caller draws nothing in its place (AC 15, 20)', () => {
    expect(perLitreCopy(t, null, format)).toBeNull();
  });

  it('writes "7,37 €/L" and "7,37 € por litro", each with the non-breaking space before the euro sign', () => {
    expect(perLitreCopy(t, 737, format)).toEqual({ text: `7,37${NBSP}€/L`, spoken: `7,37${NBSP}€ por litro` });
  });

  it('writes the visible text with no "Desde" and no "por litro", and the twin with no "/L" (AC 14)', () => {
    const copy = perLitreCopy(t, 1090, format);
    expect(copy?.text).toBe(`10,90${NBSP}€/L`);
    expect(copy?.text).not.toMatch(/Desde|por litro/);
    expect(copy?.spoken).not.toContain('/L');
  });

  it('keeps the thousands separator of every euro string on a large figure', () => {
    expect(perLitreCopy(t, 123_450, format)?.text).toBe(`1.234,50${NBSP}€/L`);
  });

  it('writes the euro through the injected formatter alone, so a second writer of the figure cannot hide here', () => {
    const marked: OilRowFormat = { euros: (cents) => `<${cents}>`, volume: (ml) => `[${ml}]` };
    expect(perLitreCopy(t, 737, marked)).toEqual({ text: '<737>/L', spoken: '<737> por litro' });
    expect(oilRowTags(t, oil({ volumeMl: 4000 }), marked)?.items[0].text).toBe('[4000]');
  });
});
