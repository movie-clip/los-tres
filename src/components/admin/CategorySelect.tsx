'use client';

import { useFormStatus } from 'react-dom';

import type { CategoryGroup, CategoryTarget } from '@/server/admin/category-mappings';

import { SelectField, type SelectFieldProps, type SelectOptionGroup } from './SelectField';

/** The Select field of a row: while the row's form saves it ignores the pointer and stays in the focus order. */
export function CategorySelect(props: Omit<SelectFieldProps, 'readOnly'>) {
  const { pending } = useFormStatus();
  return <SelectField {...props} readOnly={pending} />;
}

/**
 * The targets under their groups (S18.2 D-2, D-7): one heading per group that holds a target, in the admin's group
 * order, its targets in tree order beneath it. A group with no target draws no heading, and a group is never an option.
 */
export function targetOptionGroups(groups: CategoryGroup[], targets: CategoryTarget[]): SelectOptionGroup[] {
  return groups
    .map((group) => ({
      key: String(group.id),
      label: group.name,
      options: targets
        .filter((target) => target.groupId === group.id)
        .map((target) => ({ value: String(target.id), label: target.name })),
    }))
    .filter((group) => group.options.length > 0);
}
