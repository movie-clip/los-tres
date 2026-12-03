'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react';

import styles from './CategorySort.module.css';
import { isSortStepKey, sortBlurAction, sortChangeAction, sortKeyAction, type SortAction } from './sort-commit';

export type CategorySortOption = {
  /** The value submitted, already the public URL value. */
  value: string;
  /** Already translated, for example "Precio: de menor a mayor". */
  label: string;
};

export type CategorySortProps = {
  /** Form target, the category path without a query. The form is a GET, so the browser builds the query. */
  action: string;
  /** Visible label of the select, for example "Ordenar por". */
  label: string;
  /** Text of the submit button, for example "Ordenar". Drawn with no script, and until the script is ready. */
  submitLabel: string;
  /** Name of the select, which is the query parameter that carries the sort. */
  name: string;
  options: CategorySortOption[];
  /**
   * The `value` of the applied sort: the sort the list is in now, never the requested one.
   * The script compares the select with it to tell a new choice from the applied one.
   */
  selected: string;
  /**
   * Fields kept across the submit, in order: the listing parameters of `categoryListingParams`
   * without the sort and the page (`marca`, `viscosidad`, `volumen`, `acea`), then the selected
   * car (`coche`). Empty adds none.
   */
  hidden: { name: string; value: string }[];
  /**
   * The sort note under the select row (S17.2), for example "Los productos sin volumen
   * indicado aparecen al final.". Null or omitted: no note.
   */
  note?: string | null;
  /**
   * The keyboard hint (S17.1b), for example "Pulsa Intro para aplicar el orden elegido.".
   * Not visible: it describes the select once the script runs. Null or omitted: no hint.
   */
  applyHint?: string | null;
};

const SELECT_ID = 'category-sort';
const HINT_ID = 'category-sort-hint';

/**
 * `server`: the server markup and the hydration render, the no-script control.
 * `applied`: the script runs and the select showed the applied sort: no button.
 * `pending`: the script runs and the select already showed another option (a choice made
 * before the script was ready, or a value the browser restored): the button stays.
 */
type Mode = 'server' | 'applied' | 'pending';

/**
 * The sort control: a GET form with a labelled native select and a submit button. With no
 * script, and until the script is ready, it is that form and the button applies the sort.
 * Once the script runs, a choice in the list or Enter applies it through the form's own
 * submit, the same request as the button; keyboard steps never apply (S17.1b, D-3). Page is
 * never submitted, so a change of sort lands on page 1. The note, when given, sits inside
 * the form, so it keeps the form's width limits and wraps. Display strings only.
 */
export function CategorySort({
  action,
  label,
  submitLabel,
  name,
  options,
  selected,
  hidden,
  note = null,
  applyHint = null,
}: CategorySortProps) {
  const [mode, setMode] = useState<Mode>('server');
  const selectRef = useRef<HTMLSelectElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Set by a stepping key and cleared after the task, so the change it causes is a step.
  const steppingRef = useRef(false);

  useEffect(() => {
    const select = selectRef.current;
    if (select === null) return;
    if (select.value === selected) {
      // The button is about to leave the page: focus on it moves to the select.
      if (document.activeElement === buttonRef.current) select.focus();
      setMode('applied');
    } else {
      setMode('pending');
    }
    // A page restored by Back or Forward always shows the sort the list is in (UX state 6).
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) select.value = selected;
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [selected]);

  const drawn = mode !== 'applied';
  const described = mode !== 'server' && applyHint !== null;

  function apply(sortAction: SortAction, select: HTMLSelectElement) {
    if (sortAction === 'commit') select.form?.requestSubmit();
    else if (sortAction === 'revert') select.value = selected;
  }

  function onChange(event: ChangeEvent<HTMLSelectElement>) {
    const select = event.currentTarget;
    apply(sortChangeAction(select.value, selected, steppingRef.current), select);
  }

  function onKeyDown(event: KeyboardEvent<HTMLSelectElement>) {
    const select = event.currentTarget;
    if (isSortStepKey(event)) {
      steppingRef.current = true;
      setTimeout(() => {
        steppingRef.current = false;
      }, 0);
      return;
    }
    if (event.key === 'Enter') event.preventDefault();
    apply(sortKeyAction(event.key, select.value, selected, drawn), select);
  }

  function onBlur(event: FocusEvent<HTMLSelectElement>) {
    const select = event.currentTarget;
    apply(sortBlurAction(select.value, selected, drawn), select);
  }

  return (
    <form action={action} method="get" className={styles.form} data-testid="category-sort">
      <label htmlFor={SELECT_ID} className={styles.label}>
        {label}
      </label>
      <div className={styles.row}>
        <select
          ref={selectRef}
          id={SELECT_ID}
          name={name}
          defaultValue={selected}
          className={styles.select}
          data-testid="category-sort-select"
          aria-describedby={described ? HINT_ID : undefined}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {hidden.map((field) => (
          <input key={field.name} type="hidden" name={field.name} value={field.value} />
        ))}
        {drawn ? (
          <button ref={buttonRef} type="submit" className={styles.button} data-testid="category-sort-submit">
            {submitLabel}
          </button>
        ) : null}
      </div>
      {described ? (
        <span id={HINT_ID} hidden>
          {applyHint}
        </span>
      ) : null}
      {note === null ? null : (
        <p className={styles.note} data-testid="category-sort-note">
          {note}
        </p>
      )}
    </form>
  );
}
