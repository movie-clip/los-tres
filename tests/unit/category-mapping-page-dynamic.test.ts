import { describe, expect, it, vi } from 'vitest';

// S4.2: /admin/categorias is read on every request, so a save shows on the next one. The export is a constant of
// the page module, read without rendering it: no database and no request (0006 rule 9). The server modules the page
// imports are replaced so the file loads only the page and its components, as sources-page-counts.test.ts does.

vi.mock('@/server/admin/category-mappings', () => ({ listCategoryMappingsForAdmin: async () => ({ feeds: [], targets: [] }) }));
vi.mock('@/server/auth/guard', () => ({ requireAdminPage: async () => ({}) }));
vi.mock('@/app/admin/(shell)/categorias/actions', () => ({
  assignCategoryAction: vi.fn(),
  createCategoryAndAssignAction: vi.fn(),
  markOutsideScopeAction: vi.fn(),
  removeCategoryMappingAction: vi.fn(),
}));

describe('the category mapping page module', () => {
  it('is a dynamic page, so a save is read on the next request', async () => {
    const page = await import('@/app/admin/(shell)/categorias/page');
    expect(page.dynamic).toBe('force-dynamic');
  });
});
