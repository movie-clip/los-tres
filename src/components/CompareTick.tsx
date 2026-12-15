'use client';

import { useContext } from 'react';

import { COMPARE_MAX } from './compare-picks';
import { fillSlots } from './compare-view';
import { CompareContext } from './CompareProvider';
import styles from './CompareTick.module.css';

/**
 * S19.7: the compare tick, at the end of a card's shops header (AC 1 to 6; S17.10). The one client piece the card places;
 * it renders nothing outside a provider and until the picks are loaded, so the card's server markup is today's.
 * A native checkbox in its label; with three picks an unticked card reads "Máximo 3" and cannot be ticked, yet
 * stays in the tab order with a name that says why.
 */
export function CompareTick({ productSlug }: { productSlug: string }) {
  const compare = useContext(CompareContext);
  if (compare === null) return null;
  const record = compare.records.find((item) => item.slug === productSlug);
  if (record === undefined) return null;
  const { tick } = compare.strings;
  const picked = compare.picks.some((pick) => pick.slug === productSlug);
  const full = !picked && compare.picks.length >= COMPARE_MAX;
  const state = picked ? 'on' : full ? 'full' : 'off';
  return (
    <label className={styles.tick} data-testid="compare-tick" data-state={state}>
      <span className={styles.boxWrap}>
        <input
          type="checkbox"
          className={styles.box}
          data-compare-tick={productSlug}
          checked={picked}
          aria-disabled={full ? 'true' : undefined}
          aria-label={fillSlots(picked ? tick.nameOn : full ? tick.nameFull : tick.name, { title: record.title })}
          onClick={(event) => {
            if (full) event.preventDefault();
          }}
          onChange={() => {
            if (!full) compare.toggle(productSlug);
          }}
        />
        <span className={styles.check} aria-hidden="true" />
      </span>
      <span className={styles.label}>{picked ? tick.labelOn : full ? tick.labelFull : tick.label}</span>
    </label>
  );
}
