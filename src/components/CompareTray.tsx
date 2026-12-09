'use client';

import { useId, useRef, useState } from 'react';

import { CategoryIllustration } from './CategoryIllustration';
import { COMPARE_MAX, offListCount } from './compare-picks';
import type { CompareStrings } from './compare-copy';
import { fillSlots, type ComparePage, type CompareRecord } from './compare-view';
import styles from './CompareTray.module.css';
import { CompareView } from './CompareView';

export type CompareTrayProps = {
  page: ComparePage;
  /** One to three, in tick order. */
  picks: readonly CompareRecord[];
  records: readonly CompareRecord[];
  strings: CompareStrings;
  /** A slot was pressed: the provider removes the pick and moves the focus (AC 24). */
  onRemove: (slug: string) => void;
  /** "Quitar" in the view: the provider removes the pick; the view keeps the focus (AC 45). */
  onQuit: (slug: string) => void;
};

/**
 * S19.7: the compare tray (AC 20 to 31), drawn by the provider after the listing with one pick or more: a region
 * fixed to the window's bottom, with no z-index, shadow or motion. The caption, the slots (each a remove button),
 * the empty places, "Comparar →" and a polite status. It mounts the view while open.
 */
export function CompareTray({ page, picks, records, strings, onRemove, onQuit }: CompareTrayProps) {
  const { tray } = strings;
  const captionId = useId();
  const openRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ n: number } | null>(null);
  const count = picks.length;
  const ready = count >= 2;
  const caption = tray.captions[count][offListCount(picks, records)];
  return (
    <section
      className={styles.tray}
      aria-label={tray.name}
      data-testid="compare-tray"
      data-column={page.filterColumn ? 'true' : 'false'}
    >
      <p className={styles.caption} id={captionId} data-testid="compare-tray-caption">
        {caption}
      </p>
      <div className={styles.row}>
        <ul className={styles.slots}>
          {picks.map((pick) => (
            <li key={pick.slug} className={styles.place}>
              <button
                type="button"
                className={styles.slot}
                data-testid="compare-slot"
                data-slug={pick.slug}
                aria-label={fillSlots(tray.slotRemove, { title: pick.title })}
                onClick={() => onRemove(pick.slug)}
              >
                <span className={styles.drawing} aria-hidden="true">
                  <CategoryIllustration illustration={pick.illustration} />
                </span>
                <span className={styles.badge} aria-hidden="true" />
              </button>
            </li>
          ))}
          {Array.from({ length: COMPARE_MAX - count }, (_, index) => (
            <li key={`empty-${index}`} className={styles.place} aria-hidden="true">
              <span className={styles.empty} />
            </li>
          ))}
        </ul>
        <button
          ref={openRef}
          type="button"
          className={styles.open}
          data-testid="compare-open"
          aria-label={tray.openName[count]}
          aria-disabled={ready ? undefined : 'true'}
          aria-describedby={ready ? undefined : captionId}
          onClick={() => {
            if (ready) setOpen((previous) => ({ n: (previous?.n ?? 0) + 1 }));
          }}
        >
          {tray.open} <span aria-hidden="true">→</span>
        </button>
      </div>
      <p className={styles.hidden} role="status">
        {tray.status[count]}
      </p>
      {open === null ? null : (
        <CompareView
          key={open.n}
          page={page}
          picks={picks}
          strings={strings.view}
          onRemove={onQuit}
          onClose={() => {
            setOpen(null);
            openRef.current?.focus();
          }}
        />
      )}
    </section>
  );
}
