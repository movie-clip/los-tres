import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CategoryTreeGroup } from '@/server/catalogue/category-tree';
import { BROWSE_CHIP_CAP, BROWSE_GROUP_CAP, toBrowsePanel } from '@/server/catalogue/browse-panel';

const hoisted = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/server/catalogue/category-tree', () => ({ getPublicCategoryTree: hoisted.read }));

function group(slug: string, children: number): CategoryTreeGroup {
  return {
    slug,
    name: slug,
    productCount: 1 + children,
    children: Array.from({ length: children }, (_, index) => ({ slug: `${slug}-${index}`, name: `${slug} ${index}`, productCount: 1 })),
  };
}

// S20.8 T4 (AC 8, 14): the cap of the browse panel.
describe('toBrowsePanel', () => {
  it('caps at 3 groups and 8 chips', () => {
    expect(BROWSE_GROUP_CAP).toBe(3);
    expect(BROWSE_CHIP_CAP).toBe(8);
  });

  it('is null for an empty tree', () => {
    expect(toBrowsePanel([])).toBeNull();
  });

  it('keeps every group and chip in tree order under the caps, with more false', () => {
    const tree = [group('a', 0), group('b', 8), group('c', 2)];
    expect(toBrowsePanel(tree)).toEqual({ groups: tree, more: false });
  });

  it('keeps the first 3 groups and sets more past 3', () => {
    const panel = toBrowsePanel([group('a', 1), group('b', 1), group('c', 1), group('d', 1)]);
    expect(panel?.groups.map((g) => g.slug)).toEqual(['a', 'b', 'c']);
    expect(panel?.more).toBe(true);
  });

  it('keeps the first 8 chips of a group and does not change its count', () => {
    const tree = [group('a', 11)];
    const panel = toBrowsePanel(tree);
    expect(panel?.groups[0].children.map((c) => c.slug)).toEqual(['a-0', 'a-1', 'a-2', 'a-3', 'a-4', 'a-5', 'a-6', 'a-7']);
    expect(panel?.groups[0].productCount).toBe(12);
    expect(tree[0].children).toHaveLength(11);
  });
});

// S20.8 T5 (AC 8): the read never throws.
describe('getBrowsePanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    hoisted.read.mockReset();
  });

  it('returns the capped panel of the public tree', async () => {
    hoisted.read.mockResolvedValue([group('a', 1), group('b', 0), group('c', 0), group('d', 0)]);
    const { getBrowsePanel } = await import('@/server/catalogue/browse-tree');
    expect((await getBrowsePanel())?.groups.map((g) => g.slug)).toEqual(['a', 'b', 'c']);
  });

  it('returns null for an empty tree and logs nothing', async () => {
    hoisted.read.mockResolvedValue([]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { getBrowsePanel } = await import('@/server/catalogue/browse-tree');
    expect(await getBrowsePanel()).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ['the cause code', Object.assign(new Error('select ... secret-param'), { cause: { code: '57P01' } }), '57P01'],
    ['its own code', Object.assign(new Error('boom secret-param'), { code: 'ECONNREFUSED' }), 'ECONNREFUSED'],
    ['no code', new Error('boom secret-param'), 'UNKNOWN'],
  ])('returns null on a failed read and logs one fixed line with %s', async (_label, failure, code) => {
    hoisted.read.mockRejectedValue(failure);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { getBrowsePanel } = await import('@/server/catalogue/browse-tree');
    expect(await getBrowsePanel()).toBeNull();
    expect(log.mock.calls).toEqual([[`browse: tree failed (${code})`]]);
  });
});
