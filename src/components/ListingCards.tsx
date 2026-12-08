import { ListingCard, type ListingCardProps } from './ListingCard';
import styles from './ListingCards.module.css';

export type ListingCardsItem = ListingCardProps & {
  /** A stable React key, the product slug. Never shown. */
  key: string;
};

export type ListingCardsProps = {
  /** Already in display order. The component never sorts. */
  cards: ListingCardsItem[];
  /** The id of a visible heading that names the list (aria-labelledby). Omitted: the list is unnamed. */
  labelledBy?: string;
};

/** The cards of one listing page (S19.6): one panel per product, no container. Display strings only. */
export function ListingCards({ cards, labelledBy }: ListingCardsProps) {
  return (
    <ul className={styles.list} aria-labelledby={labelledBy}>
      {cards.map(({ key, ...card }) => (
        <ListingCard key={key} {...card} />
      ))}
    </ul>
  );
}
