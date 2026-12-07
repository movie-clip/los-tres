import { createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SearchForm, type SearchFormProps } from '@/components/SearchForm';
import { FIXED_CATEGORY_TREE } from '@/db/category-tree';
import { VEHICLE_CATALOGUE } from '@/db/vehicle-catalogue';
import { CAR_HEADER, PATH_HEADER } from '@/server/car/request';
import type { ActiveVehicle } from '@/server/car/vehicles';
import type { HomeCatalogue } from '@/server/catalogue/home-catalogue';

import messages from '../../messages/es-ES.json';
import { startRequest } from '../support/next-request';

// S19.4 T14 (ACs 19, 20, 50, 58): the home search box without script. The live panel is drawn by script only,
// so the server HTML of the hero form with `live` is the HTML without it, the header and page forms ignore it,
// and the whole home holds no combobox, listbox, key cap or shortcut. The page's hand-over of `live` (the
// endpoint, the car and the finished strings) is read from its element tree, with no render.

const hoisted = vi.hoisted(() => ({ read: vi.fn() }));

vi.mock('@/server/catalogue/home-catalogue', () => ({ getHomeCatalogue: hoisted.read }));
vi.mock('next/headers', async () => (await import('../support/next-request')).nextHeadersModule);
vi.mock('@/server/car/vehicles', async () => {
  const { VEHICLE_CATALOGUE: catalogue } = await import('@/db/vehicle-catalogue');
  const vehicles: ActiveVehicle[] = catalogue.slice(0, 1).map((entry) => ({
    id: 1,
    slug: entry.slug,
    make: entry.make,
    makeSlug: entry.makeSlug,
    model: entry.model,
    modelSlug: entry.modelSlug,
    generation: entry.generation,
    yearFrom: entry.yearFrom,
    yearTo: entry.yearTo,
    engine: entry.engine,
    fuel: entry.fuel,
    powerCv: entry.powerCv,
  }));
  return { readActiveVehicles: async () => vehicles };
});
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('use-intl/core');
  const all = (await import('../../messages/es-ES.json')).default;
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: 'es-ES', messages: all, namespace } as never) as unknown,
  };
});
vi.mock('@/db/client', () => ({
  getDb: () => {
    throw new Error('the home reached the database');
  },
  closeDb: async () => undefined,
}));

const LIVE = {
  endpoint: '/api/buscar',
  car: 'seat-leon-iii',
  strings: {
    listLabel: 'Resultados de la búsqueda',
    categories: 'Categorías',
    products: 'Productos',
    from: 'desde',
    failed: 'No hemos podido cargar los resultados. Pulsa Buscar para verlos.',
    shortcut: '/',
  },
};

const form = (props: Partial<SearchFormProps> = {}) =>
  renderToStaticMarkup(
    createElement(SearchForm, {
      variant: 'hero',
      action: '/buscar',
      formLabel: 'Buscar',
      fieldLabel: 'Buscar un producto',
      button: 'Buscar',
      hint: 'Por nombre, referencia o EAN',
      value: null,
      placeholder: 'aceite 5W-30, filtro…',
      car: 'seat-leon-iii',
      ...props,
    }),
  );

const SCRIPT_ONLY = /role="combobox"|role="listbox"|role="option"|role="status"|aria-keyshortcuts|aria-autocomplete|aria-expanded|aria-controls|<kbd/;

describe('SearchForm with live, before script (ACs 19, 58)', () => {
  it('renders the hero exactly as without live', () => {
    expect(form({ live: LIVE })).toBe(form());
    expect(form({ live: LIVE })).not.toMatch(SCRIPT_ONLY);
  });

  it('renders the hero with live and no car exactly as without live', () => {
    expect(form({ car: null, live: { ...LIVE, car: null } })).toBe(form({ car: null }));
  });

  it('ignores live on the header and page variants', () => {
    expect(form({ variant: 'header', hint: null, live: LIVE })).toBe(form({ variant: 'header', hint: null }));
    expect(form({ variant: 'page', value: 'filtro', live: LIVE })).toBe(form({ variant: 'page', value: 'filtro' }));
  });
});

const group: HomeCatalogue['tree'][number] = {
  slug: FIXED_CATEGORY_TREE.slug,
  name: FIXED_CATEGORY_TREE.name,
  productCount: 50,
  children: [],
};

beforeEach(() => {
  hoisted.read.mockReset();
  hoisted.read.mockResolvedValue({ tree: [group], figures: { products: 50, groups: 1 } } satisfies HomeCatalogue);
});

async function homeElement(carSlug: string | null) {
  startRequest(carSlug === null ? {} : { [CAR_HEADER]: carSlug, [PATH_HEADER]: '/' });
  const { default: HomePage } = await import('@/app/(public)/page');
  return HomePage();
}

/** Every element of a tree whose type is the given component. */
function elementsOf(node: ReactNode, type: unknown): { props: Record<string, unknown> }[] {
  if (Array.isArray(node)) return node.flatMap((child) => elementsOf(child as ReactNode, type));
  if (!isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  const own = node.type === type ? [{ props }] : [];
  return [...own, ...elementsOf(props.children as ReactNode, type)];
}

describe('the home without script (ACs 19, 20, 50)', () => {
  it('keeps the native form, its role, data-search-page, the three test ids and the hint, with no panel markup', async () => {
    const html = renderToStaticMarkup(await homeElement(null));
    const hero = /<form [^>]*data-testid="home-search"[^>]*>[\s\S]*?<\/form>/.exec(html)?.[0] ?? '';
    expect(hero).toMatch(/<form [^>]*role="search"/);
    expect(hero).toMatch(/<form [^>]*method="get"/);
    expect(hero).toMatch(/<form [^>]*action="\/buscar"/);
    expect(hero).toMatch(/data-search-page=""/);
    expect(hero).toMatch(/<input [^>]*type="search"[^>]*data-testid="home-search-input"|<input [^>]*data-testid="home-search-input"/);
    expect(hero).toMatch(/<button [^>]*data-testid="home-search-button"/);
    expect(hero).toContain(`>${messages.Home.searchHint}<`);
    expect(html).not.toMatch(SCRIPT_ONLY);
  });

  it('hands the hero the panel endpoint, the finished strings and no car when none is selected', async () => {
    const [hero] = elementsOf(await homeElement(null), SearchForm);
    expect(hero.props.variant).toBe('hero');
    expect(hero.props.live).toEqual({
      endpoint: '/api/buscar',
      car: null,
      strings: {
        listLabel: 'Resultados de la búsqueda',
        categories: 'Categorías',
        products: 'Productos',
        from: 'desde',
        failed: 'No hemos podido cargar los resultados. Pulsa Buscar para verlos.',
        shortcut: '/',
      },
    });
  });

  it('hands the hero the selected car, the same slug the form carries', async () => {
    const slug = VEHICLE_CATALOGUE[0].slug;
    const [hero] = elementsOf(await homeElement(slug), SearchForm);
    expect(hero.props.car).toBe(slug);
    expect((hero.props.live as { car: string | null }).car).toBe(slug);
  });
});
