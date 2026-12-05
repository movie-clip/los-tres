import { FieldHint } from './FieldHint';
import styles from './SelectField.module.css';

export type SelectOption = { value: string; label: string };

/** A native `optgroup`: a heading that cannot be chosen, over its options. */
export type SelectOptionGroup = { key: string; label: string; options: SelectOption[] };

export type SelectFieldProps = {
  id: string;
  name: string;
  label: string;
  options: SelectOption[];
  /** Headed groups of options, drawn after `options` (S18.2: the targets under their groups). */
  optionGroups?: SelectOptionGroup[];
  /** The unselected first option ("Elige una tienda"); absent on an edit, where a choice is always made. */
  prompt?: string;
  /** The option value to start from; an uncontrolled field, so a form reset restores it. '' selects the prompt. */
  defaultValue: string;
  /** While a submit is in flight the field ignores the pointer but stays in the focus order. */
  readOnly?: boolean;
  /** The field message, already translated. Its presence marks the field invalid. */
  error?: string;
  hint?: string;
  /**
   * The id of an element that names what the field acts on (a row's category). The select is then named by its
   * visible label followed by that element, so a list of identical labels still gives each select its own name.
   */
  labelledBy?: string;
  testId?: string;
};

/**
 * A labelled native select, in the look of the text field. The label is always
 * visible, a message and a hint are joined to it with aria-describedby, and
 * there is no custom arrow. A long option is clipped with an ellipsis in the
 * closed control and read in full in the open list.
 */
export function SelectField({
  id,
  name,
  label,
  options,
  optionGroups,
  prompt,
  defaultValue,
  readOnly,
  error,
  hint,
  labelledBy,
  testId,
}: SelectFieldProps) {
  const labelId = `${id}-label`;
  const messageId = `${id}-error`;
  const hintId = `${id}-hint`;
  const described = [error ? messageId : null, hint ? hintId : null].filter(Boolean).join(' ');
  const classes = [styles.select, error ? styles.invalid : '', readOnly ? styles.readOnly : ''].filter(Boolean).join(' ');
  return (
    <div className={styles.field}>
      <label id={labelledBy ? labelId : undefined} htmlFor={id} className={styles.label}>
        {label}
      </label>
      <select
        id={id}
        name={name}
        aria-labelledby={labelledBy ? `${labelId} ${labelledBy}` : undefined}
        defaultValue={defaultValue}
        aria-invalid={error ? 'true' : undefined}
        aria-readonly={readOnly || undefined}
        aria-describedby={described || undefined}
        className={classes}
        data-testid={testId}
      >
        {prompt !== undefined ? <option value="">{prompt}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
        {optionGroups?.map((group) => (
          <optgroup key={group.key} label={group.label}>
            {group.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {error ? (
        <span id={messageId} className={styles.message}>
          {error}
        </span>
      ) : null}
      {hint ? <FieldHint id={hintId} text={hint} /> : null}
    </div>
  );
}
