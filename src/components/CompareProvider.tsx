'use client';

import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { readPicks, refreshPicks, removePick, togglePick, writePicks, type PickStorage } from './compare-picks';
import type { CompareStrings } from './compare-copy';
import type { ComparePage, CompareRecord } from './compare-view';
import { CompareTray } from './CompareTray';
import styles from './CompareTray.module.css';

export type CompareProviderProps = {
  page: ComparePage;
  /** One record per card of this page, once for the page (AC 48). */
  records: CompareRecord[];
  strings: CompareStrings;
  children?: ReactNode;
};

export type CompareContextValue = {
  page: ComparePage;
  records: readonly CompareRecord[];
  strings: CompareStrings;
  picks: readonly CompareRecord[];
  toggle: (slug: string) => void;
};

/** Null outside a provider and until the picks are loaded: every tick renders nothing then. */
export const CompareContext = createContext<CompareContextValue | null>(null);

/** The tab's storage, or null when the browser refuses it (AC 15). */
function tabStorage(): PickStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * S19.7: the category page's one compare island (04-design § Client and server split). On the server and while
 * hydrating it renders its children only, so the page is today's HTML (AC 9). After mount it reads the category's
 * picks, refreshes them from this page (AC 17), and from then on gives the ticks their state and draws the tray
 * after the listing, with its spacer at the end of body. Nothing leaves the tab (AC 11).
 */
export function CompareProvider({ page, records, strings, children }: CompareProviderProps) {
  const [picks, setPicks] = useState<CompareRecord[] | null>(null);
  const storage = useRef<PickStorage | null>(null);
  const pendingFocus = useRef<{ slug: string; index: number } | null>(null);

  useEffect(() => {
    storage.current = tabStorage();
    const stored = storage.current === null ? [] : readPicks(storage.current, page.categorySlug);
    const refreshed = refreshPicks(stored, records);
    if (storage.current !== null) writePicks(storage.current, page.categorySlug, refreshed);
    // Loaded after mount on purpose: the server and the first client render hold no pick.
    setPicks(refreshed);
  }, [page.categorySlug, records]);

  const save = useCallback(
    (next: CompareRecord[]) => {
      if (storage.current !== null) writePicks(storage.current, page.categorySlug, next);
      setPicks(next);
    },
    [page.categorySlug],
  );

  const toggle = useCallback(
    (slug: string) => {
      const record = records.find((item) => item.slug === slug);
      if (picks === null || record === undefined) return;
      save(togglePick(picks, record));
    },
    [picks, records, save],
  );

  const remove = useCallback(
    (slug: string, fromTray: boolean) => {
      if (picks === null) return;
      if (fromTray) pendingFocus.current = { slug, index: picks.findIndex((pick) => pick.slug === slug) };
      save(removePick(picks, slug));
    },
    [picks, save],
  );

  // After a slot press (AC 24): the next slot, else "Comparar →"; with none left, the product's tick on this page,
  // else the page's h1.
  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === null || picks === null) return;
    pendingFocus.current = null;
    if (picks.length > 0) {
      const slots = document.querySelectorAll<HTMLElement>('[data-testid="compare-slot"]');
      (slots[pending.index] ?? document.querySelector<HTMLElement>('[data-testid="compare-open"]'))?.focus();
      return;
    }
    const tick = document.querySelector<HTMLElement>(`input[data-compare-tick="${pending.slug}"]`);
    if (tick !== null) {
      tick.focus();
      return;
    }
    const heading = document.querySelector<HTMLElement>('main h1');
    if (heading !== null) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [picks]);

  const value = useMemo<CompareContextValue | null>(
    () => (picks === null ? null : { page, records, strings, picks, toggle }),
    [page, records, strings, picks, toggle],
  );

  const drawn = picks !== null && picks.length > 0;
  return (
    <CompareContext.Provider value={value}>
      {children}
      {drawn ? (
        <CompareTray
          page={page}
          picks={picks}
          records={records}
          strings={strings}
          onRemove={(slug) => remove(slug, true)}
          onQuit={(slug) => remove(slug, false)}
        />
      ) : null}
      {drawn ? createPortal(<div className={styles.spacer} aria-hidden="true" />, document.body) : null}
    </CompareContext.Provider>
  );
}
