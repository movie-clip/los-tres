'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useFormStatus } from 'react-dom';

import type { CategoryActionState, CategoryRowState } from '@/app/admin/(shell)/categorias/actions';
import type { CategoryGroup } from '@/server/admin/category-mappings';

import { CategorySelect } from './CategorySelect';
import { CategoryTreeNameField } from './CategoryTreeNameField';
import { FieldHint } from './FieldHint';
import { InfoBlock } from './InfoBlock';
import { LinkButton } from './LinkButton';
import { PendingButton } from './PendingButton';
import type { ShownResult } from './category-result';
import styles from './CategoryNewPanel.module.css';

/** What every row's "Categoría nueva" needs from the page. */
export type NewCategorySetup = {
  /** Every group of the tree in the admin's order, an empty one included. */
  groups: CategoryGroup[];
  nameMax: number;
  /** The category list, where groups are made. */
  treeHref: string;
};

/** A refusal of the name or the group of a create-and-map save. */
export type NewCategoryRefusalState = Extract<CategoryActionState, { status: 'refused_new' }>;

export type CategoryNewPanelProps = {
  /** The row's own id base, so two open panels never share an id. */
  idBase: string;
  feedId: number;
  feedCategory: string;
  /** The id of the row's name element: both fields are named by their label and it. */
  nameId: string;
  /** What the row is now: the sentence above the fields says what the save changes. */
  current: CategoryRowState;
  /** Every group of the tree in the admin's order, an empty one included. */
  groups: CategoryGroup[];
  nameMax: number;
  /** The category list, where groups are made. */
  treeHref: string;
  /** The feed's one form action. */
  formAction: (form: FormData) => void;
  /** A refusal of this row that arrived after the panel opened, else null. */
  refusal: NewCategoryRefusalState | null;
  /** Any result of this row that arrived after the panel opened, else null. */
  ownResult: ShownResult | null;
  /** "Cancelar" and Escape, never while a save is pending. */
  onCancel: () => void;
};

type Typed = { name: string; group: string };

const NAME_REASONS = new Set(['name_required', 'name_too_long', 'name_no_address', 'name_taken']);

/**
 * The form of "Categoría nueva" (S18.2, 03-ux W4 to W7): a name that starts as the shop's text, a group, and one
 * save that creates the category and maps the row to it. It holds what the admin typed and chose in its own state,
 * so a save on another row of the feed never blanks it, and a refusal of its own row brings the echo back. A
 * refusal is drawn at its field, never as a line under the row.
 */
export function CategoryNewPanel(props: CategoryNewPanelProps) {
  const { feedId, feedCategory, groups, formAction, refusal, ownResult } = props;
  const firstGroup = groups.length === 1 ? String(groups[0].id) : '';
  const [typed, setTyped] = useState<Typed>(() =>
    refusal ? { name: refusal.typedName, group: refusal.typedGroupId } : { name: feedCategory, group: firstGroup },
  );
  // A new refusal of this row brings back what was sent; replaced during render, never in an effect.
  const [seen, setSeen] = useState(refusal);
  if (refusal !== seen) {
    setSeen(refusal);
    if (refusal) setTyped({ name: refusal.typedName, group: refusal.typedGroupId });
  }

  const boxRef = useRef<HTMLDivElement>(null);
  const nameField = () => boxRef.current?.querySelector<HTMLInputElement>('input[name="name"]') ?? null;
  const groupField = () => boxRef.current?.querySelector<HTMLSelectElement>('select[name="groupId"]') ?? null;

  // On open: into the name field with the caret after the prefill, or onto the link when there is no group.
  useEffect(() => {
    const input = nameField();
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    } else {
      boxRef.current?.querySelector<HTMLElement>('a')?.focus();
    }
  }, []);

  // React resets the form after its action and a select does not follow its default: put both values back, then
  // move focus to a refused field. A failed save leaves focus on the submit button.
  useEffect(() => {
    if (!ownResult) return;
    const input = nameField();
    const select = groupField();
    if (input) input.value = typed.name;
    if (select) select.value = [...select.options].some((option) => option.value === typed.group) ? typed.group : '';
    if (ownResult.status !== 'refused_new') return;
    if (NAME_REASONS.has(ownResult.reason)) input?.focus();
    else select?.focus();
    // Only a new result of this row puts the values back; typing in between is the admin's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownResult]);

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget);
        const name = data.get('name');
        const group = data.get('groupId');
        setTyped({ name: typeof name === 'string' ? name : '', group: typeof group === 'string' ? group : '' });
      }}
    >
      <input type="hidden" name="feedId" value={feedId} />
      <input type="hidden" name="feedCategory" value={feedCategory} />
      <input type="hidden" name="intent" value="create" />
      <PanelBody {...props} typed={typed} boxRef={boxRef} />
    </form>
  );
}

type PanelBodyProps = CategoryNewPanelProps & { typed: Typed; boxRef: RefObject<HTMLDivElement | null> };

/** Inside the form, so it reads the form's pending state. */
function PanelBody({ idBase, feedCategory, nameId, current, groups, nameMax, treeHref, refusal, onCancel, typed, boxRef }: PanelBodyProps) {
  const t = useTranslations('Admin.Categories');
  const tTree = useTranslations('Admin.CategoryTree');
  const tForm = useTranslations('Admin.Form');
  const tErrors = useTranslations('Admin.Form.Errors');
  const { pending } = useFormStatus();
  const titleId = useId();
  const values = { category: feedCategory };

  const nameError = (): string | null => {
    switch (refusal?.reason) {
      case 'name_required':
        return tErrors('nameRequired');
      case 'name_too_long':
        return tErrors('nameTooLong', { max: nameMax });
      case 'name_no_address':
        return tTree('errorNameNoAddress');
      case 'name_taken': {
        const address = tTree('addressValue', { address: refusal.slug ?? '' });
        if (refusal.holder === null) return tTree('errorNameTakenNoHolder', { address });
        const key = refusal.holder.kind === 'group' ? 'errorNameTakenGroup' : 'errorNameTakenCategory';
        return t(key, { address, holder: refusal.holder.name });
      }
      default:
        return null;
    }
  };
  const groupError =
    refusal?.reason === 'group_required' ? tTree('errorTargetRequired') : refusal?.reason === 'group_gone' ? t('errorGroupGone') : undefined;

  const cancel = (
    <button
      type="button"
      className={pending ? `${styles.cancel} ${styles.cancelHeld}` : styles.cancel}
      aria-disabled={pending || undefined}
      onClick={() => {
        if (!pending) onCancel();
      }}
      data-testid="category-new-cancel"
    >
      {tForm('cancel')}
    </button>
  );
  const hintId = `${idBase}-new-name-hint`;

  return (
    <div
      ref={boxRef}
      role="group"
      aria-labelledby={titleId}
      className={styles.panel}
      data-testid="category-new-panel"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          if (!pending) onCancel();
        }
      }}
    >
      <span id={titleId} className={styles.title}>
        {t('newTitle', values)}
      </span>
      {groups.length === 0 ? (
        <>
          <InfoBlock title={t('newNoGroupTitle')} body={t('newNoGroupBody')} testId="category-new-nogroup">
            <LinkButton href={treeHref} label={t('newNoGroupLink')} testId="category-new-tree-link" />
          </InfoBlock>
          <div className={styles.buttons}>{cancel}</div>
        </>
      ) : (
        <>
          <span className={styles.body}>
            {current.kind === 'mapped'
              ? t('newBodyChange', { ...values, target: current.targetName })
              : t('newBodyAssign', values)}
          </span>
          <div className={styles.fields}>
            <div className={styles.field}>
              <CategoryTreeNameField
                id={`${idBase}-new-name`}
                label={t('newNameLabel')}
                labelledBy={nameId}
                defaultValue={typed.name}
                error={nameError()}
                hintId={hintId}
                testId="category-new-name"
              />
              <FieldHint id={hintId} text={tTree('addHint')} />
            </div>
            <div className={styles.field}>
              <CategorySelect
                id={`${idBase}-new-group`}
                name="groupId"
                label={t('newGroupLabel')}
                labelledBy={nameId}
                prompt={groups.length > 1 ? tTree('movePrompt') : undefined}
                options={groups.map((group) => ({ value: String(group.id), label: group.name }))}
                defaultValue={typed.group}
                error={groupError}
                hint={t('newGroupHint')}
                testId="category-new-group"
              />
            </div>
          </div>
          <div className={styles.buttons}>
            {cancel}
            <PendingButton
              variant="filled"
              label={t('newSubmit')}
              pendingLabel={tForm('saving')}
              ariaLabel={t('newSubmitName', values)}
              testId="category-new-submit"
            />
          </div>
        </>
      )}
    </div>
  );
}
