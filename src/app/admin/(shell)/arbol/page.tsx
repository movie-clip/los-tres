import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { CategoryTree } from '@/components/admin/CategoryTree';
import { CategoryTreePage } from '@/components/admin/CategoryTreePage';
import { getSiteName } from '@/config/site';
import { LOCALE } from '@/i18n/locale';
import { readCategoryTreeForAdmin } from '@/server/admin/category-tree';
import { CATEGORY_NAME_MAX, FILTER_SETS } from '@/server/admin/category-tree-rules';
import { requireAdminPage } from '@/server/auth/guard';

import {
  createCategoryAction,
  createGroupAction,
  moveCategoryAction,
  removeNodeAction,
  renameNodeAction,
  reorderNodeAction,
  setFilterSetAction,
} from './actions';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  // Next resolves metadata before the page body, so this is a server entry point of
  // an admin route: the role check comes first (guardrail 3). Cached per request.
  await requireAdminPage();
  const t = await getTranslations('Admin.Meta');
  return { title: t('categoryTreeTitle', { siteName: getSiteName() }) };
}

const ACTIONS = {
  createGroup: createGroupAction,
  createCategory: createCategoryAction,
  rename: renameNodeAction,
  reorder: reorderNodeAction,
  move: moveCategoryAction,
  remove: removeNodeAction,
  setFilterSet: setFilterSetAction,
};

export default async function AdminCategoryTreePage() {
  // The role check of this page (guardrail 3); the layout also checks, once per request.
  await requireAdminPage();
  const [t, admin, tree] = await Promise.all([
    getTranslations('Admin.CategoryTree'),
    getTranslations('Admin'),
    readCategoryTreeForAdmin(),
  ]);

  // The client part's words depend on each answer (names, addresses, counts), so it reads them itself: only the
  // messages it uses, picked with t.raw, so a test that mocks getTranslations alone still renders the page.
  const messages = {
    Admin: {
      CategoryTree: admin.raw('CategoryTree'),
      Form: {
        saving: admin.raw('Form.saving'),
        failedTitle: admin.raw('Form.failedTitle'),
        failedBody: admin.raw('Form.failedBody'),
        Errors: { nameRequired: admin.raw('Form.Errors.nameRequired'), nameTooLong: admin.raw('Form.Errors.nameTooLong') },
      },
    },
  };

  return (
    <CategoryTreePage
      heading={t('heading')}
      rules={[t('ruleStructure'), t('ruleAddress'), t('rulePublic'), t('ruleFilterSet'), t('ruleRemove')]}
      summary={t('summary', { groups: tree.groups.length, categories: tree.categoryCount })}
    >
      <NextIntlClientProvider locale={LOCALE} messages={messages}>
        <CategoryTree tree={tree} actions={ACTIONS} nameMax={CATEGORY_NAME_MAX} filterSets={FILTER_SETS} />
      </NextIntlClientProvider>
    </CategoryTreePage>
  );
}
