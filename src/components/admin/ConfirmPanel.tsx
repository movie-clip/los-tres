'use client';

import { useId } from 'react';
import { useFormStatus } from 'react-dom';

import { ActionButton } from './ActionButton';
import { PendingButton } from './PendingButton';
import styles from './ConfirmPanel.module.css';

export type ConfirmPanelProps = {
  /** "¿Desactivar el feed 3 de Tienda?", already translated. */
  title: string;
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  /** Shown on the confirm button while the surrounding form is submitting. */
  confirmPendingLabel: string;
  /** Called by "Cancelar" and by Escape. */
  onCancel: () => void;
  testId?: string;
  /**
   * Opt-in. While the surrounding form is submitting, "Cancelar" is aria-disabled (it stays focusable and
   * ignores a press, greyed as a pending button) and Escape does nothing, so a pending action cannot be left
   * looking cancelled (S3.9 delete). Off by default: "Cancelar" and Escape close the panel even while pending.
   */
  holdWhilePending?: boolean;
};

/**
 * An inline confirmation, in the admin notice look. Rendered inside the form
 * that carries the action, so the confirm button submits it. Cancel first, then
 * confirm. Never a browser dialog and never a modal.
 */
export function ConfirmPanel({
  title,
  body,
  cancelLabel,
  confirmLabel,
  confirmPendingLabel,
  onCancel,
  testId,
  holdWhilePending,
}: ConfirmPanelProps) {
  const titleId = useId();
  const { pending } = useFormStatus();
  const held = Boolean(holdWhilePending) && pending;
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className={styles.panel}
      data-testid={testId}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          if (!held) onCancel();
        }
      }}
    >
      <span id={titleId} className={styles.title}>
        {title}
      </span>
      <span className={styles.body}>{body}</span>
      <div className={styles.buttons}>
        {holdWhilePending ? (
          // The same element pending or not, so focus stays on it; the outlined look and its pending grey are
          // composed from PendingButton's module, as ActionButton composes them.
          <button
            type="button"
            className={held ? `${styles.cancel} ${styles.cancelHeld}` : styles.cancel}
            aria-disabled={held || undefined}
            onClick={() => {
              if (!held) onCancel();
            }}
            data-testid="source-cancel"
          >
            {cancelLabel}
          </button>
        ) : (
          <ActionButton label={cancelLabel} onClick={onCancel} testId="source-cancel" />
        )}
        <PendingButton variant="filled" label={confirmLabel} pendingLabel={confirmPendingLabel} testId="source-confirm-yes" />
      </div>
    </div>
  );
}
