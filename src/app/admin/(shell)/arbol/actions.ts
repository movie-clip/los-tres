'use server';

import 'server-only';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { getSiteUrl } from '@/config/auth';
import {
  createCategory,
  createGroup,
  moveCategory,
  removeNode,
  renameNode,
  reorderNode,
  setCategoryFilterSet,
  type TreeActionState,
  type TreeWrite,
} from '@/server/admin/category-tree';
import { isAdminRefusal, requireAdminAction } from '@/server/auth/guard';
import { isSameSiteOrigin } from '@/server/auth/origin';
import { driverErrorCode, errorCode } from '@/server/error-code';

// Create, rename, reorder, move and remove a group or a category of the tree
// (S18.1, guardrail 3), and set a category's filter set (S18.4). Each action checks the role first, then the origin,
// then runs one writer, which is one transaction. The answer is a state for the
// page, never a redirect. Logs carry a fixed prefix and a code: never a name,
// an id, an email or an error message (guardrail 5). Public pages read the tree
// on every request, so only the tree screen is revalidated.

export type {
  AdminCategoryTree,
  AdminTreeCategory,
  AdminTreeGroup,
  TreeActionState,
  TreeNameRefusal,
  TreeNodeKind,
} from '@/server/admin/category-tree';
export type { FilterSet } from '@/server/admin/category-tree-rules';

/** A fresh failed state each time: the screen tells two results apart by identity. */
const failed = (): TreeActionState => ({ status: 'failed' });

/** Whether this request came from the site's own origin. Reads no body. */
async function originAllowed(): Promise<boolean> {
  const requestHeaders = await headers();
  return isSameSiteOrigin(requestHeaders.get('origin'), getSiteUrl());
}

/** Steps 2 to 4 of an action, after the role check. */
async function apply(form: FormData, write: (form: FormData) => Promise<TreeWrite>): Promise<TreeActionState> {
  try {
    if (!(await originAllowed())) {
      console.error('admin-category-tree: refused (ORIGIN)');
      return failed();
    }
  } catch (error) {
    console.error(`admin-category-tree: failed (${errorCode(error)})`);
    return failed();
  }

  let result: TreeWrite;
  try {
    result = await write(form);
  } catch (error) {
    console.error(`admin-category-tree: failed (${driverErrorCode(error)})`);
    return failed();
  }

  revalidatePath('/admin/arbol');
  return result;
}

export async function createGroupAction(_previous: TreeActionState, form: FormData): Promise<TreeActionState> {
  const who = await requireAdminAction();
  if (isAdminRefusal(who)) {
    if (who.reason === 'unauthenticated') redirect('/admin/acceso?aviso=sesion');
    return failed();
  }
  return apply(form, createGroup);
}

export async function createCategoryAction(_previous: TreeActionState, form: FormData): Promise<TreeActionState> {
  const who = await requireAdminAction();
  if (isAdminRefusal(who)) {
    if (who.reason === 'unauthenticated') redirect('/admin/acceso?aviso=sesion');
    return failed();
  }
  return apply(form, createCategory);
}

export async function renameNodeAction(_previous: TreeActionState, form: FormData): Promise<TreeActionState> {
  const who = await requireAdminAction();
  if (isAdminRefusal(who)) {
    if (who.reason === 'unauthenticated') redirect('/admin/acceso?aviso=sesion');
    return failed();
  }
  return apply(form, renameNode);
}

export async function reorderNodeAction(_previous: TreeActionState, form: FormData): Promise<TreeActionState> {
  const who = await requireAdminAction();
  if (isAdminRefusal(who)) {
    if (who.reason === 'unauthenticated') redirect('/admin/acceso?aviso=sesion');
    return failed();
  }
  return apply(form, reorderNode);
}

export async function moveCategoryAction(_previous: TreeActionState, form: FormData): Promise<TreeActionState> {
  const who = await requireAdminAction();
  if (isAdminRefusal(who)) {
    if (who.reason === 'unauthenticated') redirect('/admin/acceso?aviso=sesion');
    return failed();
  }
  return apply(form, moveCategory);
}

export async function removeNodeAction(_previous: TreeActionState, form: FormData): Promise<TreeActionState> {
  const who = await requireAdminAction();
  if (isAdminRefusal(who)) {
    if (who.reason === 'unauthenticated') redirect('/admin/acceso?aviso=sesion');
    return failed();
  }
  return apply(form, removeNode);
}

export async function setFilterSetAction(_previous: TreeActionState, form: FormData): Promise<TreeActionState> {
  const who = await requireAdminAction();
  if (isAdminRefusal(who)) {
    if (who.reason === 'unauthenticated') redirect('/admin/acceso?aviso=sesion');
    return failed();
  }
  return apply(form, setCategoryFilterSet);
}
