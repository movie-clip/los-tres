'use client';

import { useTranslations } from 'next-intl';
import type { Ref } from 'react';

import { useCountText } from './useCountText';
import styles from './FeedDeleteResultLine.module.css';

/** What a feed delete of this shop last did, when it is told in the shop box: the row it concerned is gone. */
export type FeedDeleteShown =
  | { status: 'deleted'; feedId: number; offers: number; mappings: number; fitments: number }
  /** The feed no longer existed: `text` is the finished sentence. */
  | { status: 'gone'; text: string };

export type FeedDeleteResultLineProps = {
  result: FeedDeleteShown;
  /** Focus goes here after a result: the line is focusable but not in the Tab order. */
  ref?: Ref<HTMLDivElement>;
};

/**
 * The shop box's one line after a feed delete (S3.9): the feed's id and the counts of what was removed, or that
 * the feed no longer existed. A status that takes focus after a result, so it is read once; modelled on
 * CategoryResultLine. Names no shop and no address. The deleted sentence needs `Admin.Sources.doneFeedDeleted`
 * from the page's provider; nothing else is translated here.
 */
export function FeedDeleteResultLine({ result, ref }: FeedDeleteResultLineProps) {
  const t = useTranslations('Admin.Sources');
  const formatCount = useCountText();
  const text =
    result.status === 'gone'
      ? result.text
      : t('doneFeedDeleted', {
          id: result.feedId,
          offers: result.offers,
          offersText: formatCount(result.offers),
          mappings: result.mappings,
          mappingsText: formatCount(result.mappings),
          fitments: result.fitments,
          fitmentsText: formatCount(result.fitments),
        });
  return (
    <div ref={ref} role="status" tabIndex={-1} className={styles.line} data-testid="shop-delete-result">
      {text}
    </div>
  );
}
