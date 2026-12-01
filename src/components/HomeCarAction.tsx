'use client';

import { useRef, useState, useSyncExternalStore } from 'react';

import type { PickerMake } from '@/server/car/picker';

import { pickCar } from './car-pick';
import type { CarControlProps } from './CarControl';
import { CarPickerDialog, type CarDialogStrings } from './CarPickerDialog';
import styles from './HomeCarAction.module.css';

export type HomeCarActionProps = {
  /** CarControlProps['car']: null for no car and for an unrecognised car. No database id. */
  car: CarControlProps['car'];
  options: PickerMake[];
  /** The hrefs without script, from the header's links: the picker page, and the picker at the car. */
  links: { select: string; change: string | null };
  /** The root category listing with the car kept; non-null exactly when `car` is not null. */
  browseHref: string | null;
  /** Finished strings: the action reads no message file. */
  strings: {
    label: string;
    select: string;
    change: string;
    changeLabel: string;
    hint: string;
    browse: string;
    dialog: CarDialogStrings;
  };
};

type DialogOpen = { startAtCar: boolean; n: number };

const subscribeNever = () => () => {};

/**
 * The home's car action (S17.4): a second way into the header's picker, not a second
 * mechanism. With no car, the "Selecciona tu coche" button and a hint; with a car, its name,
 * a link to the whole catalogue for it and "Cambiar". Not a group named "Tu coche": the label
 * is plain text, so the header's group stays the only one on the page. No "Quitar": removal
 * stays in the header.
 *
 * Without script the two dialog actions are links to the picker page; with script they are
 * buttons that open the same dialog, and a pick goes through the header's one pick path.
 * Storage is written only by that pick; this action runs no effect.
 */
export function HomeCarAction({ car, options, links, browseHref, strings }: HomeCarActionProps) {
  // False on the server and while hydrating, true after: the actions swap from link to button.
  const scripted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const [dialog, setDialog] = useState<DialogOpen | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  function openDialog(startAtCar: boolean, opener: HTMLElement) {
    openerRef.current = opener;
    setDialog((previous) => ({ startAtCar, n: (previous?.n ?? 0) + 1 }));
  }

  function closeDialog() {
    setDialog(null);
    openerRef.current?.focus();
  }

  return (
    <div className={styles.action} data-testid="home-car-action">
      <span className={styles.label}>{strings.label}</span>
      {car === null ? (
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
          <span className={styles.name} data-testid="home-car-name">
            {car.name}
          </span>
          {browseHref === null ? null : (
            <a href={browseHref} className={styles.button} data-testid="home-car-browse">
              {strings.browse}
            </a>
          )}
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
          onPick={pickCar}
        />
      )}
    </div>
  );
}
