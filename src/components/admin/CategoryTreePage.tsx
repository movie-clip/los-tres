import styles from './CategoryTreePage.module.css';

export type CategoryTreePageProps = {
  heading: string;
  /** The four rule sentences, in order. */
  rules: string[];
  /** "1 grupo · 5 categorías". */
  summary: string;
  /** The tree screen: the add-group form, the page slot and the groups. */
  children: React.ReactNode;
};

/** The page column of "Árbol de categorías": title, the rules, the summary, then the screen. */
export function CategoryTreePage({ heading, rules, summary, children }: CategoryTreePageProps) {
  return (
    <main className="page">
      <h1 className={styles.heading}>{heading}</h1>
      <div className={styles.rules} data-testid="tree-rules">
        {rules.map((rule) => (
          <p key={rule} className={styles.rule}>
            {rule}
          </p>
        ))}
      </div>
      <p className={styles.summary} data-testid="tree-summary">
        {summary}
      </p>
      {children}
    </main>
  );
}
