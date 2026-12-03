import { ShopGroup, type FeedDeleteAction, type ShopGroupView } from './ShopGroup';
import type { SourceRowAction } from './SourceRow';
import styles from './SourcesList.module.css';

export type SourcesListProps = {
  /** Accessible name of the list, "Tiendas y sus feeds". */
  label: string;
  shops: ShopGroupView[];
  /** The server actions, passed down by the page: this component imports nothing from src/server. */
  shopAction: SourceRowAction;
  feedAction: SourceRowAction;
  /** Deletes one feed (S3.9). */
  deleteAction: FeedDeleteAction;
};

/** The shops, in the order given, each with its feeds. Display strings only. */
export function SourcesList({ label, shops, shopAction, feedAction, deleteAction }: SourcesListProps) {
  return (
    <ul className={styles.list} aria-label={label} data-testid="sources-list">
      {shops.map((shop) => (
        <ShopGroup key={shop.id} shop={shop} shopAction={shopAction} feedAction={feedAction} deleteAction={deleteAction} />
      ))}
    </ul>
  );
}
