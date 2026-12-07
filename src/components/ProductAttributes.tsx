import type { ReactNode } from 'react';

import styles from './ProductAttributes.module.css';

/** At most this many approvals are drawn while the control after the list is closed (06-ux § States, S17.3 D-21). */
export const APPROVALS_VISIBLE = 8;

/**
 * One fact of the product card, finished by the page (S19.13). `value` is a single
 * short value that never breaks; `tokens` is one unbreakable span per token, joined by
 * ", "; `list` is the approvals; `mono` is an identifier (Referencia, EAN) in the
 * monospace face; `from` is "Desde", its price drawn by the card's FactPrice.
 */
export type ProductAttributeRow =
  | { key: string; kind: 'value'; label: string; value: string }
  | { key: string; kind: 'tokens'; label: string; tokens: readonly string[] }
  | {
      key: string;
      kind: 'list';
      label: string;
      items: readonly string[];
      /** Product.approvalsMore with the count behind it; null when nothing collapses. */
      moreLabel: string | null;
      /** Product.approvalsFewer, the open control label. */
      fewerLabel: string;
    }
  | { key: string; kind: 'mono'; label: string; value: string }
  | { key: string; kind: 'from'; label: string; value: ReactNode };

export type ProductAttributesProps = {
  /** Only the facts the product holds, in display order, never empty: the card draws no list for none. */
  rows: readonly ProductAttributeRow[];
};

function Items({ items }: { items: readonly string[] }) {
  return (
    <ul className={styles.items}>
      {items.map((item, index) => (
        <li key={index} className={styles.item}>
          {item}
        </li>
      ))}
    </ul>
  );
}

function Value({ row }: { row: ProductAttributeRow }) {
  if (row.kind === 'value') {
    return <dd className={`${styles.value} ${styles.nowrap}`}>{row.value}</dd>;
  }
  if (row.kind === 'mono') {
    return <dd className={`${styles.value} ${styles.mono}`}>{row.value}</dd>;
  }
  if (row.kind === 'from') {
    return <dd className={styles.value}>{row.value}</dd>;
  }
  if (row.kind === 'tokens') {
    const last = row.tokens.length - 1;
    return (
      <dd className={styles.value}>
        {row.tokens.map((token, index) => (
          <span key={index}>
            <span className={styles.nowrap}>
              {token}
              {index < last ? ',' : ''}
            </span>
            {index < last ? ' ' : ''}
          </span>
        ))}
      </dd>
    );
  }
  const collapses = row.moreLabel !== null && row.items.length > APPROVALS_VISIBLE;
  if (!collapses) {
    return (
      <dd className={`${styles.value} ${styles.listValue}`}>
        <Items items={row.items} />
      </dd>
    );
  }
  // One list, then the control after it (S17.3, D-21, DL-13): the items after the
  // eighth carry `data-extra` and are not drawn while the summary-only details is closed,
  // so DOM order, visual order and reading order agree, open or closed, with no script.
  return (
    <dd className={`${styles.value} ${styles.listValue}`}>
      <ul className={styles.items}>
        {row.items.map((item, index) => (
          <li
            key={index}
            className={styles.item}
            data-extra={index >= APPROVALS_VISIBLE ? '' : undefined}
          >
            {item}
          </li>
        ))}
      </ul>
      <details className={styles.more} data-testid="product-attributes-more">
        <summary className={styles.summary} data-testid="product-attributes-toggle">
          <span className={styles.moreLabel}>{row.moreLabel}</span>
          <span className={styles.fewerLabel}>{row.fewerLabel}</span>
          <span className={styles.chevron} aria-hidden="true" />
        </summary>
      </details>
    </dd>
  );
}

/**
 * The facts of the product card (S19.13): a headless description list, the term
 * above its value. Display strings only: the page decides which rows exist and builds
 * every label. Every value is a React text node, never markup. The approvals control
 * composes the Vehicle list look: a summary-only native `details` after the list,
 * which works without script and is in the first HTML (S17.3, D-21).
 */
export function ProductAttributes({ rows }: ProductAttributesProps) {
  return (
    <dl className={styles.list} data-testid="product-attributes">
      {rows.map((row) => (
        <div key={row.key} className={styles.row} data-testid="product-attribute">
          <dt className={styles.term}>{row.label}</dt>
          <Value row={row} />
        </div>
      ))}
    </dl>
  );
}
