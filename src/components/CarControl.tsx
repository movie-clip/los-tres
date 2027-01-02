'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import type { PickerMake } from '@/server/car/picker';

import { CAR_CHANGE_ID, FOCUS_KEY, focusHeaderCarChange, hrefWithCar, pickCar } from './car-pick';
import styles from './CarControl.module.css';
import { forgetSelectedCar, forgetUnrecognisedCar, readStoredCar } from './car-storage';
import { CarPickerDialog, type CarDialogStrings } from './CarPickerDialog';
import { knownCarSlugs } from './recent-cars';

const PICKER_PATH = '/mi-coche';

/** Finished strings: the control reads no message file. */
export type CarStrings = {
  /** Car.groupLabel: the accessible name of the group, and the no-car control's words below 40rem. */
  groupLabel: string;
  /** Car.select: the no-car control's accessible name, and its words from 40rem. */
  select: string;
  /** Car.short, for example "León III": the chip's words below 40rem; null with no car. */
  short: string | null;
  /** Car.changeNamed with the full name: the change control's accessible name; null with no car. */
  changeNamed: string | null;
  /** Car.removeLabel: the accessible name of the "×". */
  removeLabel: string;
  dialog: CarDialogStrings;
};

export type CarControlProps = {
  /** The selected car, or null. No database id: it never reaches the browser. */
  car: { slug: string; makeSlug: string; modelSlug: string; name: string } | null;
  /** The slug-shaped `coche` the server did not recognise, else null. */
  unrecognised: string | null;
  /** The page was opened with a `coche`, valid or not: the stored car is not restored then. */
  cochePresent: boolean;
  options: PickerMake[];
  /** The hrefs without script: the picker page, the picker at the current car, the page without `coche`. */
  links: { select: string; change: string | null; remove: string | null };
  strings: CarStrings;
};

type DialogOpen = { startAtCar: boolean; n: number };

const subscribeNever = () => () => {};

/**
 * The car control of the public header (S5.7, S20.3): a group named "Tu coche" that fills the
 * header's car slot. With no car it is one control, the glyph and "Tu coche" or "Selecciona tu
 * coche"; with a car it is one chip of two, the car's name, which changes it, and "×", which
 * removes it. Both lengths of the words are in the markup and the stylesheet shows one; the
 * accessible name never depends on the width.
 *
 * Without script the actions are links: to the picker page, and to this page without
 * `coche`. With script the first two become buttons that open the picker dialog; every
 * car change is a full document load, because the shared header is not re-rendered on a
 * soft navigation (a stale car would show). Storage holds the list of recent cars and is
 * touched only by the picker (a pick goes first), "×" (forgets the car, none selected
 * after) and the unknown-car clear (forgets that car only); opening a URL with `coche` never
 * writes it. Every write prunes slugs the picker tree no longer holds.
 */
export function CarControl({ car, unrecognised, cochePresent, options, links, strings }: CarControlProps) {
  // False on the server and while hydrating, true after: the actions swap from link to button.
  const scripted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const [dialog, setDialog] = useState<DialogOpen | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const known = useMemo(() => knownCarSlugs(options), [options]);

  // Restore the stored car once on a page opened without `coche`, with no history entry;
  // forget the stored car the server did not recognise, and that car only.
  useEffect(() => {
    if (window.location.pathname === PICKER_PATH) return;
    if (!cochePresent) {
      // A `coche` already in the address (a proxy that did not run) must not loop.
      if (new URLSearchParams(window.location.search).has('coche')) return;
      const stored = readStoredCar();
      if (stored !== null) window.location.replace(hrefWithCar(stored));
      return;
    }
    forgetUnrecognisedCar(unrecognised, known);
  }, [cochePresent, unrecognised, known]);

  // After a dialog selection the page reloads: put focus on the change control, once. Not before
  // its button form is drawn: focus set on the link is lost when hydration replaces the link.
  useEffect(() => {
    if (!scripted) return;
    const state = window.history.state as Record<string, unknown> | null;
    if (state === null || typeof state !== 'object' || !(FOCUS_KEY in state)) return;
    focusHeaderCarChange();
    const rest = { ...state };
    delete rest[FOCUS_KEY];
    window.history.replaceState(rest, '');
  }, [scripted]);

  function openDialog(startAtCar: boolean, opener: HTMLElement) {
    openerRef.current = opener;
    setDialog((previous) => ({ startAtCar, n: (previous?.n ?? 0) + 1 }));
  }

  function closeDialog() {
    setDialog(null);
    openerRef.current?.focus();
  }

  const words = (short: string | null, full: string) => (
    <>
      <span className={styles.glyph} aria-hidden="true" />
      <span className={styles.words}>
        <span className={styles.short}>{short}</span>
        <span className={styles.full}>{full}</span>
      </span>
    </>
  );

  return (
    <>
      <div
        role="group"
        aria-label={strings.groupLabel}
        className={car === null ? styles.control : `${styles.control} ${styles.chip}`}
        data-testid="car-control"
      >
        {car === null ? (
          scripted ? (
            <button
              type="button"
              className={styles.select}
              aria-haspopup="dialog"
              aria-label={strings.select}
              data-testid="car-select"
              onClick={(event) => openDialog(false, event.currentTarget)}
            >
              {words(strings.groupLabel, strings.select)}
            </button>
          ) : (
            <a href={links.select} className={styles.select} aria-label={strings.select} data-testid="car-select">
              {words(strings.groupLabel, strings.select)}
            </a>
          )
        ) : (
          <>
            {scripted ? (
              <button
                type="button"
                id={CAR_CHANGE_ID}
                className={styles.change}
                aria-haspopup="dialog"
                aria-label={strings.changeNamed ?? undefined}
                data-testid="car-change"
                onClick={(event) => openDialog(true, event.currentTarget)}
              >
                {words(strings.short, car.name)}
              </button>
            ) : (
              <a
                href={links.change ?? links.select}
                id={CAR_CHANGE_ID}
                className={styles.change}
                aria-label={strings.changeNamed ?? undefined}
                data-testid="car-change"
              >
                {words(strings.short, car.name)}
              </a>
            )}
            <a
              href={links.remove ?? '/'}
              className={styles.remove}
              aria-label={strings.removeLabel}
              data-testid="car-remove"
              onClick={() => forgetSelectedCar(car.slug, known)}
            >
              <span aria-hidden="true">×</span>
            </a>
          </>
        )}
      </div>
      {dialog === null ? null : (
        <CarPickerDialog
          key={dialog.n}
          options={options}
          car={car}
          startAtCar={dialog.startAtCar}
          strings={strings.dialog}
          onClose={closeDialog}
          onPick={(slug) => pickCar(slug, known)}
        />
      )}
    </>
  );
}
