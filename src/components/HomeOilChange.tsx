import { useId } from 'react';

import { CategoryIllustration, type IllustrationKey } from './CategoryIllustration';
import { GoLink } from './GoLink';
import { HomeOilChangeReveal } from './HomeOilChangeReveal';
import styles from './HomeOilChange.module.css';

export type HomeOilChangeOfferCard = {
  state: 'offer';
  /** The part key: a stable React key and the data-part value. */
  key: string;
  /** Finished part name, from the message file. */
  partName: string;
  illustration: IllustrationKey;
  /** The product page with the car kept, and the product's title. */
  product: { href: string; title: string };
  /** The held volume, written by formatVolumeMl, and its spoken twin; null draws no tag. */
  volume: { text: string; spoken: string } | null;
  /** The /go/<offer> anchor: finished href, accessible name, price text and "en {shop}". */
  shop: { href: string; accessibleName: string; price: string; shopAt: string };
};

export type HomeOilChangeEmptyCard = {
  state: 'empty';
  key: string;
  partName: string;
  illustration: IllustrationKey;
  /** The muted line, "Sin producto compatible". */
  line: string;
  /** The category link with the car kept, only when the category has a public page. */
  link: { href: string; label: string; accessibleName: string } | null;
};

export type HomeOilChangeCard = HomeOilChangeOfferCard | HomeOilChangeEmptyCard;

export type HomeOilChangeSumView = { state: 'sum'; line: string; amount: string } | { state: 'missing'; line: string };

export type HomeOilChangeProps = {
  heading: string;
  lead: string;
  /** The five parts, in order. */
  cards: HomeOilChangeCard[];
  sum: HomeOilChangeSumView;
  note: string;
};

/**
 * The home's oil-change block (S19.8): five part cards and the sum card in one row, then one note.
 * Display strings and finished hrefs only; plain anchors, whole without script. The shop line is the one GoLink.
 * HomeOilChangeReveal draws nothing: with script it keeps a link focused by keyboard inside the scrolled row.
 */
export function HomeOilChange({ heading, lead, cards, sum, note }: HomeOilChangeProps) {
  const headingId = useId();
  const rowId = useId();
  return (
    <section className={styles.block} aria-labelledby={headingId} data-testid="oil-change">
      <h2 id={headingId} className={styles.heading} data-testid="oil-change-heading">
        {heading}
      </h2>
      <div className={styles.lead}>{lead}</div>
      <div id={rowId} className={styles.scroller}>
        <ul className={styles.row} aria-labelledby={headingId} data-testid="oil-change-row">
          {cards.map((card) => (
            <li
              key={card.key}
              className={card.state === 'offer' ? styles.card : `${styles.card} ${styles.empty}`}
              data-testid="oil-change-card"
              data-part={card.key}
              data-state={card.state}
            >
              <span className={styles.art} aria-hidden="true">
                <CategoryIllustration illustration={card.illustration} />
              </span>
              <h3 className={styles.part}>{card.partName}</h3>
              {card.state === 'offer' ? (
                <>
                  <a href={card.product.href} className={styles.productLink} data-testid="oil-change-product-link">
                    <span className={styles.productName}>{card.product.title}</span>
                  </a>
                  {card.volume === null ? null : (
                    <span className={styles.tag} data-testid="oil-change-volume">
                      <span className={styles.hidden}>{card.volume.spoken}</span>
                      <span aria-hidden="true">{card.volume.text}</span>
                    </span>
                  )}
                  <GoLink
                    href={card.shop.href}
                    accessibleName={card.shop.accessibleName}
                    className={styles.shopLink}
                    testId="oil-change-shop-link"
                    label={
                      <>
                        <span className={styles.price}>{card.shop.price}</span>
                        <span className={styles.shop}>{card.shop.shopAt}</span>
                      </>
                    }
                  />
                </>
              ) : (
                <>
                  <span className={styles.slotLine}>{card.line}</span>
                  {card.link === null ? null : (
                    <a
                      href={card.link.href}
                      aria-label={card.link.accessibleName}
                      className={styles.slotLink}
                      data-testid="oil-change-slot-link"
                    >
                      {card.link.label}
                    </a>
                  )}
                </>
              )}
            </li>
          ))}
          <li className={`${styles.card} ${styles.sum}`} data-testid="oil-change-sum" data-state={sum.state}>
            <span className={styles.sumLine}>{sum.line}</span>
            {sum.state === 'sum' ? (
              <span className={styles.amount} data-testid="oil-change-sum-amount">
                {sum.amount}
              </span>
            ) : null}
          </li>
        </ul>
      </div>
      <HomeOilChangeReveal rowId={rowId} />
      <p className={styles.note} data-testid="oil-change-note">
        {note}
      </p>
    </section>
  );
}
