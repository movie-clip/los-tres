import styles from './ErrorRetry.module.css';

export type ErrorRetryProps = {
  label: string;
  pendingLabel: string;
  pending: boolean;
  onRetry: () => void;
};

/**
 * "Reintentar" on the public error page (S20.8, AC 28, 29): the Primary pill. While the
 * page draws again it reads the pending label and is aria-disabled, never `disabled`, so
 * it keeps focus; a press then does nothing. No hooks: the boundary owns the transition.
 */
export function ErrorRetry({ label, pendingLabel, pending, onRetry }: ErrorRetryProps) {
  return (
    <button
      type="button"
      className={styles.retry}
      data-testid="public-error-retry"
      aria-disabled={pending ? 'true' : undefined}
      onClick={pending ? undefined : onRetry}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}
