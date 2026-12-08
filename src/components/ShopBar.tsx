import styles from './ShopBar.module.css';

/** The bar's sentence and its one link, finished. */
export type ShopBarView = { text: string; clear: { href: string; label: string } };

/**
 * The shop bar (S19.12): with a shop chosen, under the strip and above the list, "Solo precios de …" and the
 * plain link "Ver todas las tiendas", which drops every chosen shop. Plain text, not a heading and not a live
 * region: the page loads with it. No script.
 */
export function ShopBar({ view }: { view: ShopBarView }) {
  return (
    <div className={styles.bar} data-testid="category-shop-bar">
      <p className={styles.text}>{view.text}</p>
      <a href={view.clear.href} className={styles.clear} data-testid="category-shop-bar-clear">
        {view.clear.label}
      </a>
    </div>
  );
}
