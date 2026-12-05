import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import type { CategoryActionState, CategoryRowState } from '@/app/admin/(shell)/categorias/actions';
import { CategoryNewPanel, type CategoryNewPanelProps } from '@/components/admin/CategoryNewPanel';
import { CategorySelect, targetOptionGroups } from '@/components/admin/CategorySelect';
import { resultSentences, type CategoryTranslate, type ShownResult } from '@/components/admin/category-result';
import type { CategoryGroup, CategoryTarget } from '@/server/admin/category-mappings';

import messages from '../../messages/es-ES.json';

// S18.2 (T18.2.3), the screen side of creating a category while mapping, rendered without a database:
// T-16 the new-category panel, T-17 the target select under its groups, T-18 the result sentences of a
// create-and-map save. Invented data only.

/** Three groups in the admin's order; the middle one holds no category. */
const GROUPS: CategoryGroup[] = [
  { id: 10, name: 'Grupo Uno' },
  { id: 20, name: 'Grupo Vacío' },
  { id: 30, name: 'Grupo Tres' },
];
/** The targets in tree order, each with its group. */
const TARGETS: CategoryTarget[] = [
  { id: 11, name: 'Uno A', groupId: 10, groupName: 'Grupo Uno' },
  { id: 12, name: 'Uno B', groupId: 10, groupName: 'Grupo Uno' },
  { id: 31, name: 'Tres A', groupId: 30, groupName: 'Grupo Tres' },
];

function renderSelect(groups: CategoryGroup[], targets: CategoryTarget[], defaultValue = ''): string {
  return renderToStaticMarkup(
    createElement(CategorySelect, {
      id: 'row-select',
      name: 'target',
      label: 'Categoría del sitio',
      prompt: 'Elige una categoría',
      options: [],
      optionGroups: targetOptionGroups(groups, targets),
      defaultValue,
    }),
  );
}

describe('the target select under its groups (T-17, AC 31)', () => {
  it('draws the prompt first and outside every group, then one heading per group that holds a category, in order', () => {
    const html = renderSelect(GROUPS, TARGETS);
    const select = html.slice(html.indexOf('<select'), html.indexOf('</select>'));
    expect(select).toMatch(/^<select[^>]*><option value=""[^>]*>Elige una categoría<\/option><optgroup/);
    const headings = [...select.matchAll(/<optgroup label="([^"]*)">/g)].map((match) => match[1]);
    expect(headings).toEqual(['Grupo Uno', 'Grupo Tres']);
    const groups = [...select.matchAll(/<optgroup label="([^"]*)">(.*?)<\/optgroup>/g)].map((match) => [
      match[1],
      [...match[2].matchAll(/<option value="(\d+)"[^>]*>([^<]*)<\/option>/g)].map((option) => `${option[1]}:${option[2]}`),
    ]);
    expect(groups).toEqual([
      ['Grupo Uno', ['11:Uno A', '12:Uno B']],
      ['Grupo Tres', ['31:Tres A']],
    ]);
  });

  it('a group with no category draws no heading, and no group is ever an option', () => {
    const html = renderSelect(GROUPS, TARGETS);
    expect(html).not.toContain('Grupo Vacío');
    const values = [...html.matchAll(/<option value="([^"]*)"/g)].map((match) => match[1]);
    expect(values).toEqual(['', '11', '12', '31']);
    for (const group of GROUPS) expect(values).not.toContain(String(group.id));
  });

  it('starts on the stored target', () => {
    const html = renderSelect(GROUPS, TARGETS, '12');
    expect(html).toMatch(/<option value="12" selected="">Uno B<\/option>/);
  });
});

const t = createTranslator({ locale: 'es-ES', messages, namespace: 'Admin.Categories' }) as unknown as CategoryTranslate;
const tTree = createTranslator({ locale: 'es-ES', messages, namespace: 'Admin.CategoryTree' });
const formatCount = (count: number) => new Intl.NumberFormat('es-ES', { useGrouping: 'always' }).format(count);
const formatAddress = (slug: string) => tTree('addressValue', { address: slug });

type Created = Extract<CategoryActionState, { status: 'created' }>;
type RefusedNew = Extract<CategoryActionState, { status: 'refused_new' }>;

function created(overrides: Partial<Created> = {}): Created {
  return {
    status: 'created',
    feedId: 7,
    feedCategory: 'Aceites motor 5W-30',
    previous: { kind: 'not_reviewed' },
    stored: { kind: 'mapped', targetId: 41, targetName: 'Aceites de motor y lubricantes' },
    productsChanged: 12,
    category: { id: 41, name: 'Aceites de motor y lubricantes', slug: 'aceites-de-motor-y-lubricantes', groupId: 3, groupName: 'Mantenimiento del coche' },
    ...overrides,
  };
}

function refusedNew(overrides: Partial<RefusedNew> = {}): RefusedNew {
  return {
    status: 'refused_new',
    reason: 'name_required',
    feedId: 7,
    feedCategory: 'Aceites motor 5W-30',
    typedName: '   ',
    typedGroupId: '3',
    slug: null,
    holder: null,
    ...overrides,
  };
}

describe('the result sentences of a create-and-map save (T-18, AC 25)', () => {
  it('a created category gives what was created and where, how many products followed, then its address, in that order', () => {
    expect(resultSentences(created(), t, formatCount, formatAddress)).toEqual([
      'Guardado: se ha creado la categoría «Aceites de motor y lubricantes» al final de «Mantenimiento del coche» y «Aceites motor 5W-30» ahora se asigna a ella.',
      '12 productos han pasado a Aceites de motor y lubricantes.',
      'Su dirección es /categoria/aceites-de-motor-y-lubricantes. Mientras no tenga productos que se muestren en el sitio, esa dirección da «Página no encontrada».',
    ]);
  });

  it('the products sentence follows the count the server returned, none and four digits included', () => {
    expect(resultSentences(created({ productsChanged: 0 }), t, formatCount, formatAddress)[1]).toBe(
      'Ningún producto ha cambiado de categoría.',
    );
    expect(resultSentences(created({ productsChanged: 1234 }), t, formatCount, formatAddress)[1]).toBe(
      '1.234 productos han pasado a Aceites de motor y lubricantes.',
    );
  });

  it('a refusal of the name or the group draws no line: it belongs at its field', () => {
    for (const reason of ['name_required', 'name_too_long', 'name_no_address', 'name_taken', 'group_required', 'group_gone'] as const) {
      expect(resultSentences(refusedNew({ reason }) as ShownResult, t, formatCount, formatAddress), reason).toEqual([]);
    }
  });

  it('a save to an existing category reads as before', () => {
    const saved: ShownResult = {
      status: 'saved',
      feedId: 7,
      feedCategory: 'Filtros',
      previous: { kind: 'not_reviewed' },
      stored: { kind: 'mapped', targetId: 2, targetName: 'Filtros de aceite' },
      productsChanged: 2,
    };
    expect(resultSentences(saved, t, formatCount, formatAddress)).toEqual([
      'Guardado: «Filtros» ahora se asigna a Filtros de aceite.',
      '2 productos han pasado a Filtros de aceite.',
    ]);
  });
});

const copy = messages.Admin.Categories;
const treeCopy = messages.Admin.CategoryTree;
const TREE_HREF = '/admin/arbol';

function renderPanel(overrides: Partial<CategoryNewPanelProps> = {}): string {
  const props: CategoryNewPanelProps = {
    idBase: 'row-1',
    feedId: 7,
    feedCategory: 'Aceites motor 5W-30',
    nameId: 'row-1-name',
    current: { kind: 'not_reviewed' },
    groups: [GROUPS[0]],
    nameMax: 60,
    treeHref: TREE_HREF,
    formAction: () => undefined,
    refusal: null,
    ownResult: null,
    onCancel: () => undefined,
    ...overrides,
  };
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: 'es-ES', messages } as unknown as ComponentProps<typeof NextIntlClientProvider>,
      createElement(CategoryNewPanel, props),
    ),
  );
}

/** The tag of the element carrying a test id, attributes included. */
function tagOf(html: string, testId: string): string {
  return new RegExp(`<[a-z]+\\b[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? '';
}

/** The ids an element's aria-describedby names, and the text of each. */
function describedTexts(html: string, testId: string): string[] {
  const ids = /aria-describedby="([^"]*)"/.exec(tagOf(html, testId))?.[1].split(' ') ?? [];
  return ids.map((id) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1] ?? `missing ${id}`);
}

const groupSelect = (html: string): string => {
  const start = html.indexOf('name="groupId"');
  return html.slice(start, html.indexOf('</select>', start));
};

describe('the new-category panel (T-16, AC 8 to 12, 16, 42)', () => {
  it('posts the row, the typed name and the group with intent create, and nothing else the admin can set', () => {
    const html = renderPanel();
    expect(html).toContain('<input type="hidden" name="feedId" value="7"/>');
    expect(html).toContain('<input type="hidden" name="feedCategory" value="Aceites motor 5W-30"/>');
    expect(html).toContain('<input type="hidden" name="intent" value="create"/>');
    const names = [...html.matchAll(/\bname="([^"]+)"/g)].map((match) => match[1]).sort();
    expect(names).toEqual(['feedCategory', 'feedId', 'groupId', 'intent', 'name']);
    expect(tagOf(html, 'category-new-panel')).toContain('role="group"');
    expect(html).toContain(t('newTitle', { category: 'Aceites motor 5W-30' }));
    expect(html).toContain(t('newBodyAssign', { category: 'Aceites motor 5W-30' }));
    expect(tagOf(html, 'category-new-submit')).toContain(`aria-label="${t('newSubmitName', { category: 'Aceites motor 5W-30' })}"`);
    expect(html).toContain(`>${copy.newSubmit}<`);
    expect(tagOf(html, 'category-new-cancel')).toContain('type="button"');
  });

  it('on a mapped row the sentence says the save replaces the current target', () => {
    const current: CategoryRowState = { kind: 'mapped', targetId: 11, targetName: 'Uno A' };
    const html = renderPanel({ current });
    expect(html).toContain(t('newBodyChange', { category: 'Aceites motor 5W-30', target: 'Uno A' }));
    expect(html).not.toContain(t('newBodyAssign', { category: 'Aceites motor 5W-30' }));
  });

  it('one group is chosen already and there is no prompt', () => {
    const select = groupSelect(renderPanel({ groups: [GROUPS[0]] }));
    const options = [...select.matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)</g)].map((match) => [match[1], match[2].includes('selected'), match[3]]);
    expect(options).toEqual([['10', true, 'Grupo Uno']]);
  });

  it('several groups start on the prompt and list every group in the admin order, an empty group included', () => {
    const select = groupSelect(renderPanel({ groups: GROUPS }));
    const options = [...select.matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)</g)].map((match) => [match[1], match[2].includes('selected'), match[3]]);
    expect(options).toEqual([
      ['', true, treeCopy.movePrompt],
      ['10', false, 'Grupo Uno'],
      ['20', false, 'Grupo Vacío'],
      ['30', false, 'Grupo Tres'],
    ]);
    expect(select).not.toContain('<optgroup');
  });

  it('with no group it says where groups are made and draws no field and no submit', () => {
    const html = renderPanel({ groups: [] });
    const block = tagOf(html, 'category-new-nogroup');
    expect(block).not.toBe('');
    expect(html).toContain(copy.newNoGroupTitle);
    expect(html).toContain(copy.newNoGroupBody);
    expect(html).toMatch(new RegExp(`<a href="${TREE_HREF}"[^>]*>${copy.newNoGroupLink}</a>`));
    expect(html).not.toContain('name="name"');
    expect(html).not.toContain('name="groupId"');
    expect(html).not.toContain('data-testid="category-new-submit"');
    expect(html).toContain('data-testid="category-new-cancel"');
  });

  it('the name starts as the shop text exactly, however long, and markup in it stays text', () => {
    const long = `${'Aceite sintético de motor para coche, '.repeat(3)}viscosidad 5W-30 y norma ACEA C3 premium`.slice(0, 120);
    expect(long).toHaveLength(120);
    expect(tagOf(renderPanel({ feedCategory: long }), 'category-new-name')).toContain(`value="${long}"`);
    const html = renderPanel({ feedCategory: '  <b>x</b> ' });
    expect(tagOf(html, 'category-new-name')).toContain('value="  &lt;b&gt;x&lt;/b&gt; "');
    expect(html).not.toContain('<b>');
  });

  it('both fields are named by their label and the row, and the hints are joined to them', () => {
    const html = renderPanel();
    expect(tagOf(html, 'category-new-name')).toMatch(/aria-labelledby="[^"]+ row-1-name"/);
    expect(tagOf(html, 'category-new-group')).toMatch(/aria-labelledby="[^"]+ row-1-name"/);
    expect(describedTexts(html, 'category-new-name')).toEqual([treeCopy.addHint]);
    expect(describedTexts(html, 'category-new-group')).toEqual([copy.newGroupHint]);
    expect(tagOf(html, 'category-new-name')).not.toContain('maxlength');
  });

  const nameRefusals: [string, Partial<RefusedNew>, string][] = [
    ['required', { reason: 'name_required', typedName: '   ' }, messages.Admin.Form.Errors.nameRequired],
    ['too long', { reason: 'name_too_long', typedName: 'x'.repeat(61) }, 'El nombre es demasiado largo: máximo 60 caracteres.'],
    ['no address', { reason: 'name_no_address', typedName: '!!!' }, treeCopy.errorNameNoAddress],
    [
      'taken by a category',
      { reason: 'name_taken', typedName: 'Filtros de aire', slug: 'filtros-de-aire', holder: { name: 'Filtros de aire', kind: 'category' } },
      'Este nombre daría la dirección /categoria/filtros-de-aire, que ya tiene la categoría «Filtros de aire». Cancela y asígnala desde «Categoría del sitio», o escribe otro nombre.',
    ],
    [
      'taken by a group',
      { reason: 'name_taken', typedName: 'Grupo Uno', slug: 'grupo-uno', holder: { name: 'Grupo Uno', kind: 'group' } },
      'Este nombre daría la dirección /categoria/grupo-uno, que ya tiene el grupo «Grupo Uno». Un grupo no recibe productos y no se puede elegir como categoría del sitio: escribe otro nombre.',
    ],
    [
      'taken, seen only by the database',
      { reason: 'name_taken', typedName: 'Carrera', slug: 'carrera', holder: null },
      'Este nombre daría la dirección /categoria/carrera, que ya está en uso. Elige otro nombre.',
    ],
  ];

  it.each(nameRefusals)('a name refusal (%s) sits at the name field with the typed name kept', (_name, overrides, message) => {
    const refusal = refusedNew({ typedGroupId: '30', ...overrides });
    const html = renderPanel({ groups: GROUPS, refusal, ownResult: refusal });
    const field = tagOf(html, 'category-new-name');
    expect(field).toContain('aria-invalid="true"');
    expect(field).toContain(`value="${refusal.typedName}"`);
    expect(describedTexts(html, 'category-new-name')).toEqual([message, treeCopy.addHint]);
    expect(tagOf(html, 'category-new-group')).not.toContain('aria-invalid');
    // The chosen group is kept too.
    expect(groupSelect(html)).toMatch(/<option value="30" selected="">/);
  });

  it.each([
    ['not chosen', 'group_required', '', treeCopy.errorTargetRequired],
    ['gone', 'group_gone', '20', copy.errorGroupGone],
  ] as const)('a group refusal (%s) sits at the group select with the typed name kept', (_name, reason, typedGroupId, message) => {
    const refusal = refusedNew({ reason, typedName: 'Nombre tecleado', typedGroupId });
    const html = renderPanel({ groups: GROUPS, refusal, ownResult: refusal });
    expect(tagOf(html, 'category-new-group')).toContain('aria-invalid="true"');
    expect(describedTexts(html, 'category-new-group')).toEqual([message, copy.newGroupHint]);
    expect(tagOf(html, 'category-new-name')).not.toContain('aria-invalid');
    expect(tagOf(html, 'category-new-name')).toContain('value="Nombre tecleado"');
  });
});
