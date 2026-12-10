'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';

import type { AdminTreeCategory, AdminTreeGroup, FilterSet } from '@/app/admin/(shell)/arbol/actions';

import { CategorySelect } from './CategorySelect';
import { CategoryTreeButton, CategoryTreeEdgeButton } from './CategoryTreeButton';
import { CategoryTreeNameField } from './CategoryTreeNameField';
import {
  CategoryTreeSlot,
  createCategoryForm,
  filterSetForm,
  groupBottomSlot,
  moveForm,
  nodeSlot,
  renameForm,
  type TreeAnswer,
  type TreeKept,
} from './CategoryTreeSlot';
import { FieldHint } from './FieldHint';
import { ValueLine } from './ValueLine';
import styles from './CategoryTreeNode.module.css';

/** What every node of the screen shares: the one form action, whether an action runs, and the current answer. */
export type TreeNodeContext = {
  formAction: (form: FormData) => void;
  busy: boolean;
  answer: TreeAnswer;
  /** What the admin typed per name field, kept after any answer but a success (#562); read even while an action runs. */
  kept: TreeKept;
  /** Every group, in order, for the move select. */
  groups: { id: number; name: string }[];
  /** The one list of filter sets, in the select's order (S18.4). */
  filterSets: readonly FilterSet[];
};

/** The form field that tells the screen which action a form asks for. The server reads no such field. */
export const INTENT = 'intent';

/** The words of each filter set, picked by the stored value (03-ux § Copy); a new value fails tsc until it has its key. */
const FILTER_SET_WORD: Record<FilterSet, 'filterSetNone' | 'filterSetEngineOil'> = {
  none: 'filterSetNone',
  engine_oil: 'filterSetEngineOil',
};

type FilterSetFormProps = {
  id: number;
  /** The category's stored filter set. */
  stored: FilterSet;
  fieldId: string;
  nameId: string;
  values: { name: string };
  ctx: TreeNodeContext;
};

/**
 * The filter-set select with "Guardar filtros" (S18.4), on a category only. React resets the form after every
 * answer, and a select keeps the default it was first drawn with, so after each render the select is set again:
 * to the value the admin last chose while the stored value is still the one it was chosen against (a refusal or a
 * failure keeps the choice, so a retry is one press), else to the stored value (a save shows the new one).
 */
function FilterSetForm({ id, stored, fieldId, nameId, values, ctx }: FilterSetFormProps) {
  const t = useTranslations('Admin.CategoryTree');
  const tForm = useTranslations('Admin.Form');
  const { formAction, busy, answer } = ctx;
  const key = filterSetForm(id);
  const boxRef = useRef<HTMLDivElement>(null);
  const chosen = useRef<{ against: FilterSet; value: string } | null>(null);

  useEffect(() => {
    const select = boxRef.current?.querySelector('select');
    if (!select) return;
    const kept = chosen.current;
    const wanted = kept !== null && kept.against === stored ? kept.value : stored;
    if (select.value !== wanted) select.value = wanted;
  });

  return (
    <form action={formAction} className={styles.nameForm} data-tree-form={key}>
      <input type="hidden" name={INTENT} value="filter-set" />
      <input type="hidden" name="id" value={id} />
      <div
        ref={boxRef}
        className={styles.field}
        onChange={(event) => {
          if (event.target instanceof HTMLSelectElement) chosen.current = { against: stored, value: event.target.value };
        }}
      >
        <CategorySelect
          id={`${fieldId}-filter-set`}
          name="filterSet"
          label={t('filterSetSelectLabel')}
          labelledBy={nameId}
          options={ctx.filterSets.map((value) => ({ value, label: t(FILTER_SET_WORD[value]) }))}
          defaultValue={stored}
          error={answer.field === key ? (answer.fieldError ?? undefined) : undefined}
        />
      </div>
      <CategoryTreeButton
        variant="outlined"
        label={t('filterSetSave')}
        pendingLabel={tForm('saving')}
        ariaLabel={t('filterSetSaveFor', values)}
        busy={busy}
        testId="tree-filter-set-save"
        nodeId={id}
      />
    </form>
  );
}

type ControlsProps = {
  kind: 'group' | 'category';
  id: number;
  name: string;
  /** The id of the element that shows the stored name. */
  nameId: string;
  /** The sibling above and below in the list the admin sees, or null at the edge. */
  previousId: number | null;
  nextId: number | null;
  /** The category's own group; null for a group. */
  groupId: number | null;
  /** The category's stored filter set; null for a group, which has no such control (D-11). */
  filterSet: FilterSet | null;
  ctx: TreeNodeContext;
};

/**
 * The controls of one node, one form each, so no control submits another's fields: the name with "Guardar
 * nombre", "Subir" and "Bajar", the move select with "Mover" (a category, when another group exists), the
 * filter-set select with "Guardar filtros" (a category), "Eliminar".
 */
function NodeControls({ kind, id, name, nameId, previousId, nextId, groupId, filterSet, ctx }: ControlsProps) {
  const t = useTranslations('Admin.CategoryTree');
  const tForm = useTranslations('Admin.Form');
  const fieldId = useId();
  const { formAction, busy, answer } = ctx;
  const values = { name };

  const renameKey = renameForm(id);
  const renameRefused = answer.field === renameKey;
  const moveKey = moveForm(id);
  const destinations = kind === 'category' ? ctx.groups.filter((group) => group.id !== groupId) : [];

  const reorder = (direction: 'up' | 'down', neighbourId: number | null) => {
    const label = direction === 'up' ? t('moveUp') : t('moveDown');
    const ariaLabel = direction === 'up' ? t('moveUpFor', values) : t('moveDownFor', values);
    const testId = direction === 'up' ? 'tree-move-up' : 'tree-move-down';
    if (neighbourId === null) return <CategoryTreeEdgeButton label={label} ariaLabel={ariaLabel} testId={testId} nodeId={id} />;
    return (
      <form action={formAction} className={styles.form}>
        <input type="hidden" name={INTENT} value="reorder" />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="direction" value={direction} />
        <input type="hidden" name="neighbourId" value={neighbourId} />
        <CategoryTreeButton
          variant="outlined"
          label={label}
          pendingLabel={tForm('saving')}
          ariaLabel={ariaLabel}
          busy={busy}
          testId={testId}
          nodeId={id}
        />
      </form>
    );
  };

  return (
    <div className={styles.controls}>
      <form action={formAction} className={styles.nameForm} data-tree-form={renameKey}>
        <input type="hidden" name={INTENT} value="rename" />
        <input type="hidden" name="id" value={id} />
        <div className={styles.field}>
          <CategoryTreeNameField
            id={`${fieldId}-name`}
            label={t('nameLabel')}
            labelledBy={nameId}
            defaultValue={ctx.kept[renameKey] ?? name}
            error={renameRefused ? answer.fieldError : null}
            testId="tree-name-field"
          />
        </div>
        <CategoryTreeButton
          variant="filled"
          label={t('saveName')}
          pendingLabel={tForm('saving')}
          ariaLabel={t('saveNameFor', values)}
          busy={busy}
          testId="tree-rename"
          nodeId={id}
        />
      </form>
      <div className={styles.buttons}>
        {reorder('up', previousId)}
        {reorder('down', nextId)}
      </div>
      {destinations.length > 0 ? (
        <form action={formAction} className={styles.nameForm} data-tree-form={moveKey}>
          <input type="hidden" name={INTENT} value="move" />
          <input type="hidden" name="id" value={id} />
          <div className={styles.field}>
            <CategorySelect
              id={`${fieldId}-move`}
              name="groupId"
              label={t('moveLabel')}
              labelledBy={nameId}
              prompt={t('movePrompt')}
              options={destinations.map((group) => ({ value: String(group.id), label: group.name }))}
              defaultValue=""
              error={answer.field === moveKey ? (answer.fieldError ?? undefined) : undefined}
            />
          </div>
          <CategoryTreeButton
            variant="outlined"
            label={t('move')}
            pendingLabel={tForm('saving')}
            ariaLabel={t('moveFor', values)}
            busy={busy}
            testId="tree-move"
            nodeId={id}
          />
        </form>
      ) : null}
      {filterSet !== null ? (
        <FilterSetForm id={id} stored={filterSet} fieldId={fieldId} nameId={nameId} values={values} ctx={ctx} />
      ) : null}
      <form action={formAction} className={styles.form}>
        <input type="hidden" name={INTENT} value="remove" />
        <input type="hidden" name="id" value={id} />
        <CategoryTreeButton
          variant="outlined"
          label={t('remove')}
          pendingLabel={t('removing')}
          ariaLabel={kind === 'group' ? t('removeGroupFor', values) : t('removeCategoryFor', values)}
          busy={busy}
          testId="tree-remove"
          nodeId={id}
        />
      </form>
    </div>
  );
}

export type CategoryTreeRowProps = {
  category: AdminTreeCategory;
  previousId: number | null;
  nextId: number | null;
  ctx: TreeNodeContext;
};

/** One category of a group: its name and address, its controls, then its own result slot. */
export function CategoryTreeRow({ category, previousId, nextId, ctx }: CategoryTreeRowProps) {
  const t = useTranslations('Admin.CategoryTree');
  const nameId = `${useId()}-node`;
  return (
    <li className={styles.row} data-testid="tree-category" data-node-id={category.id}>
      <div className={styles.info}>
        <strong id={nameId} className={styles.name} data-testid="tree-category-name">
          {category.name}
        </strong>
        <ValueLine label={t('addressLabel')} value={t('addressValue', { address: category.slug })} testId="tree-address" />
        <ValueLine
          label={t('filterSetLabel')}
          value={t(FILTER_SET_WORD[category.filterSet])}
          testId="tree-filter-set-value"
        />
      </div>
      <NodeControls
        kind="category"
        id={category.id}
        name={category.name}
        nameId={nameId}
        previousId={previousId}
        nextId={nextId}
        groupId={category.groupId}
        filterSet={category.filterSet}
        ctx={ctx}
      />
      <CategoryTreeSlot slotKey={nodeSlot(category.id)} answer={ctx.answer} testId="tree-slot-node" />
    </li>
  );
}

export type CategoryTreeGroupProps = {
  group: AdminTreeGroup;
  previousId: number | null;
  nextId: number | null;
  ctx: TreeNodeContext;
};

/**
 * One group box: its name and address, its own controls and slot, its categories in order (or a muted sentence
 * when it has none), the form that adds a category to it, and the slot under that form.
 */
export function CategoryTreeGroup({ group, previousId, nextId, ctx }: CategoryTreeGroupProps) {
  const t = useTranslations('Admin.CategoryTree');
  const baseId = useId();
  const nameId = `${baseId}-node`;
  const hintId = `${baseId}-hint`;
  const { formAction, busy, answer } = ctx;
  const addKey = createCategoryForm(group.id);
  const addRefused = answer.field === addKey;
  const { categories } = group;

  return (
    <li className={styles.group} data-testid="tree-group" data-node-id={group.id}>
      <div className={styles.info}>
        <h2 id={nameId} className={styles.groupName} data-testid="tree-group-name">
          {group.name}
        </h2>
        <ValueLine label={t('addressLabel')} value={t('addressValue', { address: group.slug })} testId="tree-address" />
      </div>
      <NodeControls
        kind="group"
        id={group.id}
        name={group.name}
        nameId={nameId}
        previousId={previousId}
        nextId={nextId}
        groupId={null}
        filterSet={null}
        ctx={ctx}
      />
      <CategoryTreeSlot slotKey={nodeSlot(group.id)} answer={answer} testId="tree-slot-node" />
      {categories.length > 0 ? (
        <ul className={styles.categories} aria-label={t('categoryListLabel', { group: group.name })}>
          {categories.map((category, index) => (
            <CategoryTreeRow
              key={category.id}
              category={category}
              previousId={index > 0 ? categories[index - 1].id : null}
              nextId={index < categories.length - 1 ? categories[index + 1].id : null}
              ctx={ctx}
            />
          ))}
        </ul>
      ) : (
        <p className={styles.groupEmpty} data-testid="tree-group-empty">
          {t('groupEmpty')}
        </p>
      )}
      <form action={formAction} className={styles.addForm} data-tree-form={addKey}>
        <input type="hidden" name={INTENT} value="create-category" />
        <input type="hidden" name="groupId" value={group.id} />
        <div className={styles.addRow}>
          <div className={styles.field}>
            <CategoryTreeNameField
              id={`${baseId}-add`}
              label={t('categoryNameLabel', { group: group.name })}
              defaultValue={ctx.kept[addKey] ?? ''}
              error={addRefused ? answer.fieldError : null}
              hintId={hintId}
              testId="tree-add-category-name"
            />
          </div>
          <CategoryTreeButton
            variant="filled"
            label={t('addCategory')}
            pendingLabel={t('adding')}
            ariaLabel={t('addCategoryFor', { group: group.name })}
            busy={busy}
            testId="tree-add-category"
            nodeId={group.id}
          />
        </div>
        <FieldHint id={hintId} text={t('addHint')} />
      </form>
      <CategoryTreeSlot slotKey={groupBottomSlot(group.id)} answer={answer} testId="tree-slot-group-bottom" />
    </li>
  );
}
