'use client';

import { useRef, useState, useSyncExternalStore } from 'react';

import type { PickerMake } from '@/server/car/picker';

import { pickCar } from './car-pick';
import styles from './CategoryCarAction.module.css';
import type { CarControlProps } from './CarControl';
import { CarPickerDialog, type CarDialogStrings } from './CarPickerDialog';

export type CategoryCarActionProps = {
  /** CarControlProps['car']: null for no car and for an unrecognised car. No database id. */
  car: CarControlProps['car'];
  options: PickerMake[];
  /** The href without script: the picker page (with the car's make and model for "Cambiar"), returning here. */
  href: string;
  /** The visible word: "Cambiar" or "Elegir". */
  label: string;
  /** The accessible name, beginning with the visible word: "Cambiar mi coche" or "Elegir mi coche". */
  ariaLabel: string;
  dialog: CarDialogStrings;
};

type DialogOpen = { n: number };

const subscribeNever = () => () => {};

/**
 * The fit line's car action (S19.5, D4): a third way into the header's picker, not a second mechanism.
 * Without script it is a link to the picker page that returns to this listing; with script it is a
 * button that opens the same dialog (at the car's engines when a car is selected), and a pick goes
 * through the one pick path. Not a group named "Tu coche": the header's stays the only one. Storage is
 * written only by that pick; this action runs no effect.
 */
export function CategoryCarAction({ car, options, href, label, ariaLabel, dialog }: CategoryCarActionProps) {
  // False on the server and while hydrating, true after: the action swaps from link to button.
  const scripted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const [open, setOpen] = useState<DialogOpen | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  function closeDialog() {
    setOpen(null);
    openerRef.current?.focus();
  }

  return (
    <>
      {scripted ? (
        <button
          ref={openerRef}
          type="button"
          className={styles.action}
          aria-haspopup="dialog"
          aria-label={ariaLabel}
          data-testid="category-car-action"
          onClick={() => setOpen((previous) => ({ n: (previous?.n ?? 0) + 1 }))}
        >
          {label}
        </button>
      ) : (
        <a href={href} className={styles.action} aria-label={ariaLabel} data-testid="category-car-action">
          {label}
        </a>
      )}
      {open === null ? null : (
        <CarPickerDialog
          key={open.n}
          options={options}
          car={car}
          startAtCar={car !== null}
          strings={dialog}
          onClose={closeDialog}
          onPick={pickCar}
        />
      )}
    </>
  );
}
