'use client';

import type { AdminCategoryTree, TreeActionState } from '@/app/admin/(shell)/arbol/actions';

import { ErrorBlock } from './ErrorBlock';
import styles from './CategoryTreeSlot.module.css';

// Where the answer of a tree action shows, and what it says (S18.1, 03-ux § States and § Result slots). The state is
// held by the tree, above every row: a removed, moved or vanished node unmounts its row when the page is read again,
// so the answer is placed by these rules against the tree as it is now, never by the row that sent the form.

/** The form an answer came from: the server's answer does not always name it (a refused name carries no id). */
export type TreeOrigin =
  | { form: 'create-group' }
  | { form: 'create-category'; groupId: number }
  | { form: 'rename' | 'reorder' | 'move' | 'remove' | 'filter-set'; id: number };

/** What the admin typed in a name field, by form key, kept after any answer but a success (#562). */
export type TreeKept = Readonly<Record<string, string>>;

/** The last answer of the screen, with the form that asked for it, and the names kept per form. */
export type TreeShown = { origin: TreeOrigin | null; result: TreeActionState; kept: TreeKept };

export const PAGE_SLOT = 'page';
export const nodeSlot = (id: number): string => `node-${id}`;
export const groupBottomSlot = (groupId: number): string => `group-${groupId}`;

export const CREATE_GROUP_FORM = 'create-group';
export const createCategoryForm = (groupId: number): string => `create-category-${groupId}`;
export const renameForm = (id: number): string => `rename-${id}`;
export const moveForm = (id: number): string => `move-${id}`;
export const filterSetForm = (id: number): string => `filter-set-${id}`;

/** The key of the name field a form carries, or null for a form with no name field. */
function nameFormKey(origin: TreeOrigin | null): string | null {
  if (origin === null) return null;
  if (origin.form === 'create-group') return CREATE_GROUP_FORM;
  if (origin.form === 'create-category') return createCategoryForm(origin.groupId);
  if (origin.form === 'rename') return renameForm(origin.id);
  return null;
}

/**
 * The kept names after an answer (#562, 02-ux § State table). For the form that was sent: a success clears its
 * entry; any other answer (a refused name, a failure, gone, a result that is not an answer) keeps the submitted
 * name exactly, untrimmed. Every other form's entry is left as it is; a form with no name sets nothing.
 */
export function nextKept(previous: TreeKept, origin: TreeOrigin | null, name: string | null, result: TreeActionState | null): TreeKept {
  const key = nameFormKey(origin);
  if (key === null || name === null) return previous;
  const status = result?.status;
  const success = origin?.form === 'rename' ? status === 'renamed' || status === 'unchanged' : status === 'created';
  if (success) {
    const rest: Record<string, string> = { ...previous };
    delete rest[key];
    return rest;
  }
  return { ...previous, [key]: name };
}

/** One of the two: a slot that holds the answer, or the form whose field holds it. */
export type TreePlacement = { slot: string; field: null } | { slot: null; field: string };

const inSlot = (slot: string): TreePlacement => ({ slot, field: null });
const inField = (field: string): TreePlacement => ({ slot: null, field });

/**
 * The place of an answer on the tree as it is now. A node or group that is no longer listed has no slot, so its
 * answer goes to the page slot, which is always there.
 */
export function placeResult(shown: TreeShown, tree: AdminCategoryTree): TreePlacement {
  const groups = new Set(tree.groups.map((group) => group.id));
  const listedCategories = new Set(tree.groups.flatMap((group) => group.categories.map((category) => category.id)));
  const nodes = new Set([...groups, ...listedCategories]);
  const node = (id: number) => (nodes.has(id) ? inSlot(nodeSlot(id)) : inSlot(PAGE_SLOT));
  const bottom = (groupId: number | null) =>
    groupId !== null && groups.has(groupId) ? inSlot(groupBottomSlot(groupId)) : inSlot(PAGE_SLOT);
  const { origin, result } = shown;

  switch (result.status) {
    case 'created':
    case 'removed':
      return result.kind === 'group' ? inSlot(PAGE_SLOT) : bottom(result.groupId);
    case 'renamed':
    case 'reordered':
    case 'moved':
    case 'unchanged':
    case 'refused_removal':
    case 'filter_set_saved':
      return node(result.id);
    case 'refused_filter_set':
      if (result.reason === 'not_a_category') return node(result.id);
      return listedCategories.has(result.id) ? inField(filterSetForm(result.id)) : inSlot(PAGE_SLOT);
    case 'refused_name':
      if (origin?.form === 'create-group') return inField(CREATE_GROUP_FORM);
      if (origin?.form === 'create-category' && groups.has(origin.groupId)) return inField(createCategoryForm(origin.groupId));
      if (origin?.form === 'rename' && nodes.has(origin.id)) return inField(renameForm(origin.id));
      return inSlot(PAGE_SLOT);
    case 'refused_target':
      return nodes.has(result.id) ? inField(moveForm(result.id)) : inSlot(PAGE_SLOT);
    case 'failed':
      if (origin === null || origin.form === 'create-group') return inSlot(PAGE_SLOT);
      if (origin.form === 'create-category') return bottom(origin.groupId);
      return node(origin.id);
    case 'gone':
    case 'idle':
      return inSlot(PAGE_SLOT);
  }
}

/** A translator in the one shape these rules need. */
export type TreeTranslate = (key: string, values?: Record<string, string | number>) => string;

export type SlotContent = { kind: 'status'; text: string } | { kind: 'error'; title: string; body: string };

/** What the screen shows now: in which slot or field, and the finished words. */
export type TreeAnswer = {
  slot: string | null;
  field: string | null;
  content: SlotContent | null;
  /** The message under the field named by `field`. */
  fieldError: string | null;
  /** What the admin typed, kept in the refused name field. */
  typed: string | null;
};

export const NO_ANSWER: TreeAnswer = { slot: null, field: null, content: null, fieldError: null, typed: null };

export type AnswerCopy = {
  /** `Admin.CategoryTree`. */
  t: TreeTranslate;
  /** `Admin.Form`. */
  form: TreeTranslate;
  /** `Admin.Form.Errors`. */
  errors: TreeTranslate;
  nameMax: number;
};

/** The message of a refused field, or null for any other answer. */
function fieldMessage(result: TreeActionState, copy: AnswerCopy): string | null {
  const { t, errors } = copy;
  if (result.status === 'refused_target') return t('errorTargetRequired');
  if (result.status === 'refused_filter_set' && result.reason === 'not_in_list') return t('errorFilterSetInvalid');
  if (result.status !== 'refused_name') return null;
  switch (result.reason) {
    case 'name_required':
      return errors('nameRequired');
    case 'name_too_long':
      return errors('nameTooLong', { max: copy.nameMax });
    case 'name_no_address':
      return t('errorNameNoAddress');
    case 'name_taken': {
      const address = t('addressValue', { address: result.slug ?? '' });
      return result.holder === null ? t('errorNameTakenNoHolder', { address }) : t('errorNameTaken', { address, holder: result.holder });
    }
  }
}

/** The words of an answer that sits in a slot: a Result line, or the Error block of a refused removal or a failure. */
function slotContent(result: TreeActionState, copy: AnswerCopy): SlotContent | null {
  const { t, form } = copy;
  const address = (slug: string) => t('addressValue', { address: slug });
  const status = (text: string): SlotContent => ({ kind: 'status', text });
  switch (result.status) {
    case 'created':
      return result.kind === 'group'
        ? status(t('doneGroupCreated', { name: result.name, address: address(result.slug) }))
        : status(t('doneCategoryCreated', { name: result.name, group: result.groupName ?? '', address: address(result.slug) }));
    case 'renamed':
      return status(t('doneRenamed', { from: result.from, to: result.to, address: address(result.slug) }));
    case 'reordered':
      return status(t('doneOrder', { name: result.name, position: result.position, total: result.total }));
    case 'moved':
      return status(t('doneMovedGroup', { name: result.name, group: result.groupName }));
    case 'unchanged':
      if (result.change === 'name') return status(t('doneUnchangedName', { name: result.name }));
      if (result.change === 'order') return status(t('doneUnchangedOrder', { name: result.name }));
      if (result.change === 'filter_set') return status(t('doneUnchangedFilterSet', { name: result.name }));
      return status(t('doneUnchangedGroup', { name: result.name, group: result.groupName ?? '' }));
    case 'removed':
      return status(
        t(result.kind === 'group' ? 'doneRemovedGroup' : 'doneRemovedCategory', { name: result.name, address: address(result.slug) }),
      );
    case 'refused_removal': {
      const title = t('removeRefusedTitle', { name: result.name });
      const sentences = [
        result.products > 0 ? t('removeReasonProducts', { count: result.products }) : null,
        result.mappings > 0 ? t('removeReasonMappings', { count: result.mappings }) : null,
        result.children > 0 ? t('removeReasonChildren', { count: result.children }) : null,
        result.products > 0 || result.mappings > 0 ? t('removeHintResolve') : null,
      ].filter((sentence): sentence is string => sentence !== null);
      return { kind: 'error', title, body: sentences.join(' ') };
    }
    case 'filter_set_saved':
      return status(t(result.filterSet === 'engine_oil' ? 'doneFilterSetEngineOil' : 'doneFilterSetNone', { name: result.name }));
    case 'gone':
      return status(t('refusedGone'));
    case 'failed':
      return { kind: 'error', title: form('failedTitle'), body: form('failedBody') };
    case 'refused_filter_set':
      if (result.reason === 'not_a_category') return status(t('errorFilterSetNotCategory'));
      return status(t('errorFilterSetInvalid'));
    case 'refused_name':
    case 'refused_target': {
      // Only when the field it concerns is no longer on the screen: the words then go to the page slot.
      const message = fieldMessage(result, copy);
      return message === null ? null : status(message);
    }
    case 'idle':
      return null;
  }
}

/** The answer of the screen for its last result, placed on the tree as it is now. */
export function treeAnswer(shown: TreeShown | null, tree: AdminCategoryTree, copy: AnswerCopy): TreeAnswer {
  if (shown === null || shown.result.status === 'idle') return NO_ANSWER;
  const placement = placeResult(shown, tree);
  if (placement.field !== null) {
    const typed = shown.result.status === 'refused_name' ? shown.result.typed : null;
    return { slot: null, field: placement.field, content: null, fieldError: fieldMessage(shown.result, copy), typed };
  }
  return { slot: placement.slot, field: null, content: slotContent(shown.result, copy), fieldError: null, typed: null };
}

export type CategoryTreeSlotProps = {
  slotKey: string;
  answer: TreeAnswer;
  testId: string;
};

/**
 * A result slot: always drawn, empty until an answer belongs here. A Result line is a status that takes focus; a
 * refused removal or a failure is the Error block, in a wrapper that takes focus.
 */
export function CategoryTreeSlot({ slotKey, answer, testId }: CategoryTreeSlotProps) {
  const content = answer.slot === slotKey ? answer.content : null;
  return (
    <div className={styles.slot} data-tree-slot={slotKey} data-testid={testId}>
      {content?.kind === 'status' ? (
        <div role="status" tabIndex={-1} className={styles.line} data-tree-focus="" data-testid="tree-result">
          {content.text}
        </div>
      ) : null}
      {content?.kind === 'error' ? (
        <div tabIndex={-1} className={styles.error} data-tree-focus="">
          <ErrorBlock title={content.title} message={content.body} />
        </div>
      ) : null}
    </div>
  );
}
