'use client';

import { useFormStatus } from 'react-dom';

import styles from './CategoryTreeNameField.module.css';

export type CategoryTreeNameFieldProps = {
  id: string;
  label: string;
  /** The id of the node's name element: the field is then named by its label and that name, so no two share a name. */
  labelledBy?: string;
  /** An uncontrolled field: the stored name, '' for a new node, or what the admin typed, kept after any answer but a success (#562). */
  defaultValue: string;
  /** The field message, already translated. Its presence marks the field invalid. */
  error: string | null;
  /** The id of a hint drawn by the form under its row, joined to the field. */
  hintId?: string;
  testId: string;
};

/**
 * The name field of the tree screen, in the Text field look. It has no maxlength, so a name over the limit reaches
 * the server and its message (03-ux S8). While its form saves it keeps its value and its place in the focus order.
 */
export function CategoryTreeNameField({ id, label, labelledBy, defaultValue, error, hintId, testId }: CategoryTreeNameFieldProps) {
  const { pending } = useFormStatus();
  const labelId = `${id}-label`;
  const messageId = `${id}-error`;
  const described = [error ? messageId : null, hintId ?? null].filter(Boolean).join(' ');
  return (
    <div className={styles.field}>
      <label id={labelId} htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        name="name"
        type="text"
        autoComplete="off"
        defaultValue={defaultValue}
        readOnly={pending}
        aria-labelledby={labelledBy ? `${labelId} ${labelledBy}` : undefined}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={described || undefined}
        className={error ? `${styles.input} ${styles.invalid}` : styles.input}
        spellCheck={false}
        data-testid={testId}
      />
      {error ? (
        <span id={messageId} className={styles.message}>
          {error}
        </span>
      ) : null}
    </div>
  );
}
