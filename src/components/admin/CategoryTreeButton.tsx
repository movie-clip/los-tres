'use client';

import { useFormStatus } from 'react-dom';

import styles from './CategoryTreeButton.module.css';

export type CategoryTreeButtonProps = {
  variant: 'filled' | 'outlined';
  label: string;
  /** Shown on this button while its own form saves. Ends with the ellipsis character. */
  pendingLabel: string;
  /** Begins with `label` and adds the node. Kept while pending, so the pressed button keeps its name. */
  ariaLabel?: string;
  /** Another form of the screen is saving: this button ignores a press and stays in the focus order. */
  busy: boolean;
  testId: string;
  /** The node it acts on, for tests and for nothing else. */
  nodeId?: number;
};

/**
 * A submit button of the tree screen, in the Pending button look. Only the button whose form was sent reads its
 * pending label; while any action of the screen runs every button is aria-disabled and ignores a press.
 */
export function CategoryTreeButton({ variant, label, pendingLabel, ariaLabel, busy, testId, nodeId }: CategoryTreeButtonProps) {
  const { pending } = useFormStatus();
  const inactive = pending || busy;
  const className = [styles.button, variant === 'filled' ? styles.filled : styles.outlined, inactive ? styles.pending : '']
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="submit"
      className={className}
      aria-label={ariaLabel ?? (pending ? label : undefined)}
      aria-disabled={inactive || undefined}
      onClick={(event) => {
        if (inactive) event.preventDefault();
      }}
      data-testid={testId}
      data-node-id={nodeId}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}

export type CategoryTreeEdgeButtonProps = {
  label: string;
  ariaLabel: string;
  testId: string;
  nodeId: number;
};

/**
 * "Subir" on the first node of a list, or "Bajar" on the last: aria-disabled, in the focus order, and a plain
 * button in no form, so a press sends nothing.
 */
export function CategoryTreeEdgeButton({ label, ariaLabel, testId, nodeId }: CategoryTreeEdgeButtonProps) {
  return (
    <button
      type="button"
      className={`${styles.button} ${styles.outlined} ${styles.pending}`}
      aria-label={ariaLabel}
      aria-disabled="true"
      data-testid={testId}
      data-node-id={nodeId}
    >
      {label}
    </button>
  );
}
