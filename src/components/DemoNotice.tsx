import styles from './DemoNotice.module.css';

/**
 * The notice for a page that lists only demo offers. The page decides when to
 * render it; the component knows nothing about demo data. No dismissal, so no
 * state to remember and no cookie.
 *
 * With `short` (the category, group and search pages, S20.5): the sentence is
 * shown from 40rem, and below 40rem a native `details`, closed in the served
 * HTML, folds it behind the short line. One form is displayed at each width,
 * so assistive technology reads the sentence once. No script. Without `short`
 * (the product page) the markup is as before.
 */
export function DemoNotice({ text, short }: { text: string; short?: string }) {
  if (short === undefined) {
    return (
      <p role="note" className={styles.notice}>
        {text}
      </p>
    );
  }
  return (
    <div role="note" className={`${styles.notice} ${styles.folding}`}>
      <p className={styles.wide}>{text}</p>
      <details className={styles.fold}>
        <summary className={styles.summary}>
          <span>{short}</span>
          <span className={styles.chevron} aria-hidden="true" />
        </summary>
        <p className={styles.body}>{text}</p>
      </details>
    </div>
  );
}
