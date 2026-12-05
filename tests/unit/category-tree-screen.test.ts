import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { AdminCategoryTree, TreeActionState } from '@/app/admin/(shell)/arbol/actions';
import { CategoryTree, type CategoryTreeActions } from '@/components/admin/CategoryTree';
import { FILTER_SETS } from '@/server/admin/category-tree-rules';

import messages from '../../messages/es-ES.json';

// S18.1 T-13 (T18.1.5): the reorder controls of the tree screen. Each "Subir" and "Bajar" that can move its node is
// its own form, and it posts the id of the sibling the admin saw on that side as `neighbourId`, so the server can
// refuse a press made on a stale list (04-design § Contract, rule 7). The first "Subir" and the last "Bajar" of
// every list are aria-disabled, sit in no form and are plain buttons, so a press sends no request. The screen is
// rendered for real, under the provider the page wraps it in; no React hook is replaced.

const TREE: AdminCategoryTree = {
  groups: [
    {
      id: 10,
      name: 'Mantenimiento',
      slug: 'mantenimiento',
      categories: [
        { id: 11, name: 'Aceite', slug: 'aceite', groupId: 10, filterSet: 'none' },
        { id: 12, name: 'Filtros de aire', slug: 'filtros-de-aire', groupId: 10, filterSet: 'none' },
        { id: 13, name: 'Filtros de aceite', slug: 'filtros-de-aceite', groupId: 10, filterSet: 'none' },
      ],
    },
    {
      id: 20,
      name: 'Frenos',
      slug: 'frenos',
      categories: [{ id: 21, name: 'Pastillas', slug: 'pastillas', groupId: 20, filterSet: 'none' }],
    },
    { id: 30, name: 'Vacío', slug: 'vacio', categories: [] },
  ],
  categoryCount: 4,
};

const action = vi.fn(async (): Promise<TreeActionState> => ({ status: 'gone' }));
const ACTIONS: CategoryTreeActions = {
  createGroup: action,
  createCategory: action,
  rename: action,
  reorder: action,
  move: action,
  remove: action,
  setFilterSet: action,
};

function render(tree: AdminCategoryTree): string {
  const admin = messages.Admin;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      {
        locale: 'es-ES',
        messages: {
          Admin: {
            CategoryTree: admin.CategoryTree,
            Form: {
              saving: admin.Form.saving,
              failedTitle: admin.Form.failedTitle,
              failedBody: admin.Form.failedBody,
              Errors: { nameRequired: admin.Form.Errors.nameRequired, nameTooLong: admin.Form.Errors.nameTooLong },
            },
          },
        },
      } as unknown as ComponentProps<typeof NextIntlClientProvider>,
      createElement(CategoryTree, { tree, actions: ACTIONS, nameMax: 60, filterSets: FILTER_SETS }),
    ),
  );
}

/** The value of the hidden field `name` in a piece of markup, or null. */
function field(html: string, name: string): string | null {
  return html.match(new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`))?.[1] ?? null;
}

/** Every form that carries a `direction`: one per reorder press the screen offers. */
function reorderForms(html: string): { id: string | null; direction: string | null; neighbourId: string | null }[] {
  return [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)]
    .map((match) => match[1])
    .filter((inner) => field(inner, 'direction') !== null)
    .map((inner) => ({ id: field(inner, 'id'), direction: field(inner, 'direction'), neighbourId: field(inner, 'neighbourId') }));
}

/** The opening tag of every button with this test id. */
function buttons(html: string, testId: string): string[] {
  return [...html.matchAll(/<button[^>]*>/g)].map((match) => match[0]).filter((tag) => tag.includes(`data-testid="${testId}"`));
}

const nodeOf = (tag: string): string | null => tag.match(/data-node-id="(\d+)"/)?.[1] ?? null;

describe('the reorder controls of the tree screen (S18.1 T-13)', () => {
  const html = render(TREE);

  it('posts the sibling above as neighbourId on every Subir that can move, among groups and inside each group', () => {
    const up = reorderForms(html).filter((form) => form.direction === 'up');
    expect(up).toEqual(
      expect.arrayContaining([
        { id: '20', direction: 'up', neighbourId: '10' },
        { id: '30', direction: 'up', neighbourId: '20' },
        { id: '12', direction: 'up', neighbourId: '11' },
        { id: '13', direction: 'up', neighbourId: '12' },
      ]),
    );
    expect(up).toHaveLength(4);
  });

  it('posts the sibling below as neighbourId on every Bajar that can move', () => {
    const down = reorderForms(html).filter((form) => form.direction === 'down');
    expect(down).toEqual(
      expect.arrayContaining([
        { id: '10', direction: 'down', neighbourId: '20' },
        { id: '20', direction: 'down', neighbourId: '30' },
        { id: '11', direction: 'down', neighbourId: '12' },
        { id: '12', direction: 'down', neighbourId: '13' },
      ]),
    );
    expect(down).toHaveLength(4);
  });

  it('never pairs a category with a node of another group or level', () => {
    const forms = reorderForms(html);
    const groupIds = new Set(['10', '20', '30']);
    const groupOf: Record<string, string> = { '11': '10', '12': '10', '13': '10', '21': '20' };
    for (const form of forms) {
      if (groupIds.has(form.id ?? '')) expect(groupIds.has(form.neighbourId ?? ''), JSON.stringify(form)).toBe(true);
      else expect(groupOf[form.neighbourId ?? ''], JSON.stringify(form)).toBe(groupOf[form.id ?? '']);
    }
  });

  it('makes the first Subir of each list aria-disabled, a plain button outside any form', () => {
    const disabled = buttons(html, 'tree-move-up').filter((tag) => tag.includes('aria-disabled="true"'));
    expect(disabled.map(nodeOf).sort()).toEqual(['10', '11', '21']);
    for (const tag of disabled) expect(tag).toContain('type="button"');
  });

  it('makes the last Bajar of each list aria-disabled, a plain button outside any form', () => {
    const disabled = buttons(html, 'tree-move-down').filter((tag) => tag.includes('aria-disabled="true"'));
    expect(disabled.map(nodeOf).sort()).toEqual(['13', '21', '30']);
    for (const tag of disabled) expect(tag).toContain('type="button"');
  });

  it('puts no disabled button inside a form, so a press on one submits nothing', () => {
    const insideForms = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map((match) => match[1]);
    expect(insideForms.length).toBeGreaterThan(0);
    for (const inner of insideForms) expect(inner).not.toContain('aria-disabled="true"');
  });

  it('gives every node one Subir and one Bajar, live or disabled', () => {
    expect(buttons(html, 'tree-move-up').map(nodeOf).sort()).toEqual(['10', '11', '12', '13', '20', '21', '30']);
    expect(buttons(html, 'tree-move-down').map(nodeOf).sort()).toEqual(['10', '11', '12', '13', '20', '21', '30']);
  });

  it('makes both buttons of a lone group disabled, and offers no reorder form at all', () => {
    const lone = render({ groups: [{ id: 5, name: 'Solo', slug: 'solo', categories: [] }], categoryCount: 0 });
    expect(reorderForms(lone)).toEqual([]);
    expect(buttons(lone, 'tree-move-up')[0]).toContain('aria-disabled="true"');
    expect(buttons(lone, 'tree-move-down')[0]).toContain('aria-disabled="true"');
  });
});
