'use client';

import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import type { PickerMake } from '@/server/car/picker';

import { pickCar } from './car-pick';
import { forgetCar, forgetSelectedCar, NO_CARS, readStoredCars, subscribeStoredCars } from './car-storage';
import type { CarControlProps } from './CarControl';
import { CarPickerDialog, type CarDialogStrings } from './CarPickerDialog';
import styles from './HomeCarAction.module.css';
import { fillCarSlots, homeCarView, knownCarSlugs, recentCarChips, type RecentCarChip } from './recent-cars';

/** Finished strings of the recent car row (S19.9); the templates are filled on the client. */
export type RecentCarStrings = {
  /** The row's accessible name. */
  label: string;
  /** Template "{make} {model}": the chip's first line. */
  title: string;
  /** Template "{make} {model} {engine}": the chip's accessible name. */
  name: string;
  /** Template "{car}": the x's accessible name. */
  forget: string;
  /** Template "{car}": the status line after a forget in place. */
  forgotten: string;
  add: string;
  addLabel: string;
};

export type HomeCarActionProps = {
  /** CarControlProps['car']: null for no car and for an unrecognised car. No database id. */
  car: CarControlProps['car'];
  options: PickerMake[];
  /** The hrefs without script, from the header's links: the picker page, and the picker at the car. */
  links: { select: string; change: string | null; remove: string | null };
  /** Finished strings: the action reads no message file. */
  strings: {
    select: string;
    change: string;
    changeLabel: string;
    hint: string;
    dialog: CarDialogStrings;
    recent: RecentCarStrings;
  };
};

export type RecentCarRowProps = {
  chips: readonly RecentCarChip[];
  /** The address car's slug, or null. */
  pressed: string | null;
  strings: RecentCarStrings;
  onPick(slug: string): void;
  onForget(slug: string): void;
  onAdd(opener: HTMLElement): void;
};

const fullName = (strings: RecentCarStrings, chip: RecentCarChip) =>
  fillCarSlots(strings.name, { make: chip.make, model: chip.model, engine: chip.engine });

/**
 * The recent cars as a list of chips, then "+ Añadir" (S19.9). Presentational: no storage, no
 * state. A chip is a pick; its x forgets the car; the address car's chip is pressed.
 */
export function RecentCarRow({ chips, pressed, strings, onPick, onForget, onAdd }: RecentCarRowProps) {
  return (
    <ul role="list" aria-label={strings.label} className={styles.row}>
      {chips.map((chip) => {
        const name = fullName(strings, chip);
        const isPressed = chip.slug === pressed;
        return (
          <li key={chip.slug} className={isPressed ? `${styles.item} ${styles.pressed}` : styles.item}>
            <button
              type="button"
              className={styles.chip}
              aria-label={name}
              aria-pressed={isPressed}
              onClick={() => onPick(chip.slug)}
            >
              <span className={styles.tile} aria-hidden="true">
                {chip.letters}
              </span>
              <span className={styles.lines}>
                <span className={styles.title}>{fillCarSlots(strings.title, { make: chip.make, model: chip.model })}</span>
                <span className={styles.engine}>{chip.engine}</span>
              </span>
            </button>
            <button
              type="button"
              className={styles.forget}
              aria-label={fillCarSlots(strings.forget, { car: name })}
              onClick={() => onForget(chip.slug)}
            >
              <span aria-hidden="true">{'\u00d7'}</span>
            </button>
          </li>
        );
      })}
      <li className={styles.addItem}>
        <button
          type="button"
          className={styles.add}
          aria-label={strings.addLabel}
          aria-haspopup="dialog"
          onClick={(event) => onAdd(event.currentTarget)}
        >
          {strings.add}
        </button>
      </li>
    </ul>
  );
}

type DialogOpen = { startAtCar: boolean; n: number };

const subscribeNever = () => () => {};

/**
 * The home's car line (S17.4, S19.3): a second way into the header's picker, not a second
 * mechanism. With no car, the "Selecciona tu coche" button and a hint; with a car, the car
 * glyph, its name and "Cambiar". No visible label and no link to a listing: the headline names
 * the car and the department cards keep it in their links (S19.3 Q-11). Not a group named
 * "Tu coche", so the header's group stays the only one on the page. No "Quitar": removal
 * stays in the header.
 *
 * Without script the two dialog actions are links to the picker page; with script they are
 * buttons that open the same dialog, and a pick goes through the header's one pick path.
 *
 * S19.9: after hydration, when the browser holds recent cars the tree can name, the chip row
 * replaces the car line or the no-car block (D-24). The server snapshot is NO_CARS, so the
 * first client render equals the server markup. Storage is reached only through
 * car-storage; this action runs no effect (focus after a forget uses flushSync).
 */
export function HomeCarAction({ car, options, links, strings }: HomeCarActionProps) {
  // False on the server and while hydrating, true after: the actions swap from link to button.
  const scripted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const [dialog, setDialog] = useState<DialogOpen | null>(null);
  const [status, setStatus] = useState('');
  const openerRef = useRef<HTMLElement | null>(null);
  const actionRef = useRef<HTMLDivElement | null>(null);
  const stored = useSyncExternalStore(subscribeStoredCars, readStoredCars, () => NO_CARS);
  const known = useMemo(() => knownCarSlugs(options), [options]);
  const chips = useMemo(() => recentCarChips(stored.cars, options), [stored, options]);
  const view = homeCarView(chips.length, car !== null);
  const pick = (slug: string) => pickCar(slug, known);

  function openDialog(startAtCar: boolean, opener: HTMLElement) {
    openerRef.current = opener;
    setDialog((previous) => ({ startAtCar, n: (previous?.n ?? 0) + 1 }));
  }

  function closeDialog() {
    setDialog(null);
    openerRef.current?.focus();
  }

  function pickChip(slug: string) {
    setStatus('');
    pick(slug);
  }

  function forget(slug: string) {
    // The address car's x does what "Quitar" does: forget it and load the page without coche (D10).
    if (slug === car?.slug) {
      forgetSelectedCar(slug, known);
      window.location.assign(links.remove ?? '/');
      return;
    }
    const index = chips.findIndex((chip) => chip.slug === slug);
    const forgotten = chips[index];
    flushSync(() => {
      forgetCar(slug, known);
      if (forgotten !== undefined) {
        setStatus(fillCarSlots(strings.recent.forgotten, { car: fullName(strings.recent, forgotten) }));
      }
    });
    // Focus the chip now in that place, else the previous one, else the control that holds the action.
    const root = actionRef.current;
    if (root === null) return;
    const left = [...root.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')];
    const target =
      left[index] ??
      left[index - 1] ??
      root.querySelector<HTMLElement>('[data-testid="home-car-change"], [data-testid="home-car-select"]');
    target?.focus();
  }

  return (
    <div className={styles.action} data-testid="home-car-action" ref={actionRef}>
      {view === 'row' ? (
        <RecentCarRow
          chips={chips}
          pressed={car?.slug ?? null}
          strings={strings.recent}
          onPick={pickChip}
          onForget={forget}
          onAdd={(opener) => openDialog(false, opener)}
        />
      ) : car === null ? (
        <>
          {scripted ? (
            <button
              type="button"
              className={styles.button}
              aria-haspopup="dialog"
              data-testid="home-car-select"
              onClick={(event) => openDialog(false, event.currentTarget)}
            >
              <span className={styles.glyph} aria-hidden="true" />
              <span>{strings.select}</span>
            </button>
          ) : (
            <a href={links.select} className={styles.button} data-testid="home-car-select">
              <span className={styles.glyph} aria-hidden="true" />
              <span>{strings.select}</span>
            </a>
          )}
          <p className={styles.hint}>{strings.hint}</p>
        </>
      ) : (
        <>
          <span className={styles.mark} aria-hidden="true" />
          <span className={styles.name} data-testid="home-car-name">
            {car.name}
          </span>
          {scripted ? (
            <button
              type="button"
              className={styles.change}
              aria-haspopup="dialog"
              aria-label={strings.changeLabel}
              data-testid="home-car-change"
              onClick={(event) => openDialog(true, event.currentTarget)}
            >
              {strings.change}
            </button>
          ) : (
            <a
              href={links.change ?? links.select}
              className={styles.change}
              aria-label={strings.changeLabel}
              data-testid="home-car-change"
            >
              {strings.change}
            </a>
          )}
        </>
      )}
      {dialog === null ? null : (
        <CarPickerDialog
          key={dialog.n}
          options={options}
          car={car}
          startAtCar={dialog.startAtCar}
          strings={strings.dialog}
          onClose={closeDialog}
          onPick={pick}
        />
      )}
      {scripted ? (
        <p role="status" className={styles.status}>
          {status}
        </p>
      ) : null}
    </div>
  );
}
