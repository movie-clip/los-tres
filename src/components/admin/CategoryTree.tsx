'use client';

import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useId, useRef } from 'react';

import type { AdminCategoryTree, FilterSet, TreeActionState } from '@/app/admin/(shell)/arbol/actions';

import { CategoryTreeButton } from './CategoryTreeButton';
import { CategoryTreeNameField } from './CategoryTreeNameField';
import { CategoryTreeGroup, INTENT, type TreeNodeContext } from './CategoryTreeNode';
import {
  CategoryTreeSlot,
  CREATE_GROUP_FORM,
  nextKept,
  PAGE_SLOT,
  treeAnswer,
  type TreeOrigin,
  type TreeShown,
} from './CategoryTreeSlot';
import { EmptyList } from './EmptyList';
import { FieldHint } from './FieldHint';
import styles from './CategoryTree.module.css';

type TreeAction = (previous: TreeActionState, form: FormData) => Promise<TreeActionState>;

/** The seven server actions, passed down by the page: this component imports nothing from src/server. */
export type CategoryTreeActions = {
  createGroup: TreeAction;
  createCategory: TreeAction;
  rename: TreeAction;
  reorder: TreeAction;
  move: TreeAction;
  remove: TreeAction;
  setFilterSet: TreeAction;
};

export type CategoryTreeProps = {
  tree: AdminCategoryTree;
  actions: CategoryTreeActions;
  /** The longest name the server accepts, for its refusal message. */
  nameMax: number;
  /** The one list of filter sets, in the select's order (S18.4), passed by the page. */
  filterSets: readonly FilterSet[];
};

const IDLE: TreeShown = { origin: null, result: { status: 'idle' }, kept: {} };

/** Next throws a redirect as an error carrying a NEXT_REDIRECT digest; it is navigation, not a failure. */
function isNextRedirect(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT');
}

/** A whole number from a form field, or null. */
function idField(form: FormData, name: string): number | null {
  const value = form.get(name);
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  return Number(value);
}

/** Which form was sent, from the screen's own `intent` field and the ids the form carries. */
function originOf(form: FormData): TreeOrigin | null {
  const intent = form.get(INTENT);
  if (intent === 'create-group') return { form: 'create-group' };
  if (intent === 'create-category') {
    const groupId = idField(form, 'groupId');
    return groupId === null ? null : { form: 'create-category', groupId };
  }
  if (intent === 'rename' || intent === 'reorder' || intent === 'move' || intent === 'remove' || intent === 'filter-set') {
    const id = idField(form, 'id');
    return id === null ? null : { form: intent, id };
  }
  return null;
}

/**
 * The tree screen below its rules: the add-group form and the page slot, then the groups in order. It holds the
 * one action state of the screen, above every row, so the answer of a removal, a move or a vanished node still
 * shows after the page is read again and the row is gone (04-design § risks). Each form names its action in the
 * field `intent`; the server reads no such field. A transport failure becomes a failed answer instead of reaching
 * the error boundary; Next's own redirect (a session that has ended) is rethrown so it still navigates to sign-in.
 */
export function CategoryTree({ tree, actions, nameMax, filterSets }: CategoryTreeProps) {
  const t = useTranslations('Admin.CategoryTree');
  const tForm = useTranslations('Admin.Form');
  const tErrors = useTranslations('Admin.Form.Errors');
  const baseId = useId();
  const headingId = `${baseId}-add`;
  const hintId = `${baseId}-hint`;

  const guarded = async (previous: TreeShown, form: FormData): Promise<TreeShown> => {
    const origin = originOf(form);
    const intent = form.get(INTENT);
    const action =
      intent === 'create-group'
        ? actions.createGroup
        : intent === 'create-category'
          ? actions.createCategory
          : intent === 'rename'
            ? actions.rename
            : intent === 'reorder'
              ? actions.reorder
              : intent === 'move'
                ? actions.move
                : intent === 'remove'
                  ? actions.remove
                  : intent === 'filter-set'
                    ? actions.setFilterSet
                    : null;
    // The name the admin sent, exactly as typed, kept per form after any answer but a success (#562).
    const sent = form.get('name');
    const name = typeof sent === 'string' ? sent : null;
    const failed: TreeActionState = { status: 'failed' };
    if (!action) return { origin, result: failed, kept: nextKept(previous.kept, origin, name, failed) };
    try {
      const result = await action(previous.result, form);
      return result && typeof result === 'object'
        ? { origin, result, kept: nextKept(previous.kept, origin, name, result) }
        : { ...previous, kept: nextKept(previous.kept, origin, name, null) };
    } catch (error) {
      if (isNextRedirect(error)) throw error;
      return { origin, result: failed, kept: nextKept(previous.kept, origin, name, failed) };
    }
  };
  const [state, formAction, pending] = useActionState(guarded, IDLE);

  // The last answer stays until the next action; while one runs no answer is shown.
  const answer = treeAnswer(pending ? null : state, tree, { t, form: tForm, errors: tErrors, nameMax });

  // After an answer, focus goes to the refused field, else to the slot that holds the answer, wherever it is now.
  // A new state is a new answer, even in the same place, so the state is a dependency of its own.
  const containerRef = useRef<HTMLDivElement>(null);
  const focusField = answer.field;
  const focusSlot = answer.slot;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const target =
      focusField !== null
        ? container.querySelector<HTMLElement>(`[data-tree-form="${focusField}"] [aria-invalid="true"]`)
        : focusSlot !== null
          ? container.querySelector<HTMLElement>(`[data-tree-slot="${focusSlot}"] [data-tree-focus]`)
          : null;
    target?.focus();
  }, [state, focusField, focusSlot]);

  const ctx: TreeNodeContext = {
    formAction,
    busy: pending,
    answer,
    kept: state.kept,
    groups: tree.groups.map((group) => ({ id: group.id, name: group.name })),
    filterSets,
  };
  const addRefused = answer.field === CREATE_GROUP_FORM;
  const { groups } = tree;

  return (
    <div ref={containerRef} className={styles.tree}>
      <section className={styles.add} aria-labelledby={headingId}>
        <h2 id={headingId} className={styles.addHeading}>
          {t('addGroupHeading')}
        </h2>
        <form action={formAction} className={styles.addForm} data-tree-form={CREATE_GROUP_FORM}>
          <input type="hidden" name={INTENT} value="create-group" />
          <div className={styles.addRow}>
            <div className={styles.field}>
              <CategoryTreeNameField
                id={`${baseId}-name`}
                label={t('groupNameLabel')}
                defaultValue={state.kept[CREATE_GROUP_FORM] ?? ''}
                error={addRefused ? answer.fieldError : null}
                hintId={hintId}
                testId="tree-add-group-name"
              />
            </div>
            <CategoryTreeButton
              variant="filled"
              label={t('addGroup')}
              pendingLabel={t('adding')}
              busy={pending}
              testId="tree-add-group"
            />
          </div>
          <FieldHint id={hintId} text={t('addHint')} />
        </form>
        <CategoryTreeSlot slotKey={PAGE_SLOT} answer={answer} testId="tree-slot-page" />
      </section>
      {groups.length === 0 ? (
        <EmptyList text={t('emptyGroups')} testId="tree-empty-groups" />
      ) : (
        <ul className={styles.groups} aria-label={t('groupListLabel')} data-testid="tree-groups">
          {groups.map((group, index) => (
            <CategoryTreeGroup
              key={group.id}
              group={group}
              previousId={index > 0 ? groups[index - 1].id : null}
              nextId={index < groups.length - 1 ? groups[index + 1].id : null}
              ctx={ctx}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
