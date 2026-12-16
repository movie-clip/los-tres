import { useId } from 'react';

import styles from './CategoryFilters.module.css';

/** One option of a group: a link that sets its value, or clears it when selected. */
export type FilterOptionView = {
  /** A stable React key, the option's URL value (a brand slug for the brand group). Never shown. */
  key: string;
  /** Link target, finished. */
  href: string;
  /** The written value, for example "5W-30", "4,5 l" or the brand name. */
  label: string;
  /** Formatted product count, for example "3". */
  count: string;
  /** The full accessible name; it begins with the visible value. */
  ariaLabel: string;
  selected: boolean;
};

/** A drawn group of chips: its label and the options in display order. No "all" option (D-6). */
export type FilterOptionsGroupView = {
  kind?: 'options';
  /** The group key, also the `data-group` value: shop (Tienda, S19.12), brand, viscosity, volume or acea. */
  key: string;
  /** Visible label, for example "Marca" or "Viscosidad SAE". */
  label: string;
  options: FilterOptionView[];
  /**
   * The line drawn in place of the chips, "Sin opciones con tu selección.", when the
   * group holds no selection and no option (D-1); null otherwise, and the chips draw.
   * Always null for brand, which draws only with options or a selection.
   */
  noOptions: string | null;
  /** How many options sit in the row of each render before the rest go behind "Más ... (n)". */
  visible: { sheet: number; column: number };
  /** Summary text of the overflow control in each render, for example "Más viscosidades (4)". */
  moreLabels: { sheet: string; column: string };
};

/** One end of the price range as its field shows it. Every string is finished. */
export type PriceFieldView = {
  name: 'precio_desde' | 'precio_hasta';
  /** Visible label, "Desde" or "Hasta". */
  label: string;
  /** The unit after the label for a screen reader, "en euros"; the visible "€" is decoration. */
  unitSpoken: string;
  /** What the address holds: the echo, a bad value as typed, or ''. */
  value: string;
  /** The value is bad and was not applied. */
  invalid: boolean;
};

/** The Precio group (S17.7): the panel's one form. Every other group is chips. */
export type FilterPriceGroupView = {
  kind: 'price';
  key: 'price';
  /** Visible label, "Precio". */
  label: string;
  /** The page's own path; the form's fields and `hidden` make its query. */
  action: string;
  /** The other selections, a non-default sort and the car, in URL order; never a price key or the page. */
  hidden: [string, string][];
  from: PriceFieldView;
  to: PriceFieldView;
  /** The line naming the bad end or ends; null with none. */
  error: string | null;
  /** "En esta categoría: de 6,50 € a 54,90 €"; null when the category has one price. */
  hint: string | null;
  /** "Aplicar". */
  apply: string;
};

/** One drawn group. Narrow on `kind === 'price'` before reading options. */
export type FilterGroupView = FilterOptionsGroupView | FilterPriceGroupView;

/** One remove chip of the strip; `key` is brand, an attribute key or price. */
export type FilterRemoveView = { key: string; href: string; label: string; ariaLabel: string };

/** A "Borrar filtros" link: the listing with no brand, attribute, shop or price range, sort and car kept, page dropped. */
export type FilterClearView = { href: string; label: string };

/** The one view model the sheet, the column and the strip all render (S19.5, 05-design C3). */
export type CategoryFiltersView = {
  /** "Filtros": the column's h2 and the sheet's h2. */
  heading: string;
  /** Drawn groups, Precio, brand, then the attributes, then Tienda last when it draws, in group order. Never empty: with no group there is no view. */
  groups: FilterGroupView[];
  /** The strip: its label ("Quitar:") and one chip per selection. Null with no selection. */
  active: { label: string; chips: FilterRemoveView[] } | null;
  /** The strip's "Borrar filtros": two or more selections; drawn below 64rem only (CSS). */
  removeAll: FilterClearView | null;
  /** "Borrar filtros" at the end of the column head and under the sheet head: one or more selections. */
  clearAll: FilterClearView | null;
  /** The toolbar's button below 64rem: "Filtros" or "Filtros · 2"; label null with none, else "Filtros, 2 seleccionados". */
  button: { text: string; label: string | null };
  /** "Cerrar": the sheet's close button. */
  close: string;
};

/** The sheet's id: the button's commandfor and popovertarget and "Cerrar" name it. One sheet per page. */
export const FILTER_SHEET_ID = 'category-filter-sheet';

/**
 * The invoker attributes of a button that opens or closes the sheet as a modal dialog (US-17.9, 03-recon § Markup).
 * The installed React types do not know `command` and `commandfor`, so they are spread from an object; React writes
 * them as they are. A browser without them falls back to the button's popovertarget.
 */
function sheetCommand(command: 'show-modal' | 'close'): Record<string, string> {
  return { commandfor: FILTER_SHEET_ID, command };
}

/** How many brand options sit in the row before "Más marcas (n)", in both renders (A-2). */
export const VISIBLE_BRAND_OPTIONS = 6;

/** How many options of an attribute group sit in the sheet's row before the rest go behind the "more" control. */
export const VISIBLE_FILTER_OPTIONS_SHEET = 8;

/** The same, in the narrower column from 64rem. */
export const VISIBLE_FILTER_OPTIONS_COLUMN = 6;

/**
 * Splits a chip list into the row and the overflow at `visible`, with the
 * one-item rule (D-2, D-6, D-7 of the 2026-11-29 run): an overflow that would
 * hide exactly one chip shows it in the row instead, so no "more" control ever
 * reads "(1)". Two hidden or more is the plain split.
 */
export function splitOverflow<T>(items: readonly T[], visible: number): { shown: T[]; more: T[] } {
  const rowLength = items.length === visible + 1 ? items.length : visible;
  return { shown: items.slice(0, rowLength), more: items.slice(rowLength) };
}

type Variant = 'sheet' | 'column';

function Option({ option }: { option: FilterOptionView }) {
  return (
    <li>
      <a
        href={option.href}
        className={option.selected ? `${styles.chip} ${styles.selected}` : styles.chip}
        aria-label={option.ariaLabel}
        aria-current={option.selected ? 'true' : undefined}
        data-testid="filter-option"
      >
        {option.selected ? <span className={styles.check} aria-hidden="true" /> : null}
        <span className={styles.name}>{option.label}</span>
        <span className={styles.count}>{option.count}</span>
      </a>
    </li>
  );
}

/**
 * One group as a list named by its visible label: the options in the row, then
 * the rest behind a native details, open on load when the selected option is
 * inside it; one hidden option is drawn in the row instead (D-6). A group with
 * nothing to choose shows its label and one text line, no list (D-1). Every
 * chip group of both renders, brand included, is drawn only through this.
 */
function FilterGroupList({ group, variant }: { group: FilterOptionsGroupView; variant: Variant }) {
  const labelId = useId();
  const { shown, more } = splitOverflow(group.options, group.visible[variant]);
  const moreOpen = more.some((option) => option.selected);
  return (
    <div className={styles.group} data-testid="filter-group" data-group={group.key}>
      <span id={labelId} className={styles.label}>
        {group.label}
      </span>
      {group.noOptions !== null ? (
        <p className={styles.noOptions} data-testid="filter-group-empty">
          {group.noOptions}
        </p>
      ) : (
        <ul className={styles.list} aria-labelledby={labelId}>
          {shown.map((option) => (
            <Option key={option.key} option={option} />
          ))}
          {more.length > 0 ? (
            <li className={styles.more}>
              <details open={moreOpen} className={styles.details} data-testid="filter-more">
                <summary className={styles.summary}>
                  <span className={styles.name}>{group.moreLabels[variant]}</span>
                  <span className={styles.chevron} aria-hidden="true" />
                </summary>
                <ul className={styles.list}>
                  {more.map((option) => (
                    <Option key={option.key} option={option} />
                  ))}
                </ul>
              </details>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}

/** One field of the Precio group: its visible label above a text box with a decorative "€" at its end. */
function PriceField({ field, testId, describedBy }: { field: PriceFieldView; testId: string; describedBy?: string }) {
  const id = useId();
  return (
    <div className={styles.priceField}>
      <label htmlFor={id} className={styles.priceLabel}>
        {field.label}
        <span className={styles.hidden}> {field.unitSpoken}</span>
      </label>
      <span className={styles.priceBox}>
        <input
          id={id}
          type="text"
          name={field.name}
          defaultValue={field.value}
          inputMode="decimal"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={12}
          className={styles.priceInput}
          aria-invalid={field.invalid ? 'true' : undefined}
          aria-describedby={describedBy}
          data-testid={testId}
        />
        <span className={styles.priceUnit} aria-hidden="true">
          €
        </span>
      </span>
    </div>
  );
}

/**
 * The Precio group (S17.7): a plain GET form to the page's own path, so "Aplicar" and Enter load the narrowed
 * listing with no script. The form has no name, so it is no landmark; its two fields are a group named by the
 * visible label. Every id is this render's own, because the sheet and the column both hold a copy.
 */
function FilterPriceGroup({ group }: { group: FilterPriceGroupView }) {
  const labelId = useId();
  const errorId = useId();
  const hintId = useId();
  const describedBy = (field: PriceFieldView) =>
    [field.invalid && group.error !== null ? errorId : null, group.hint !== null ? hintId : null]
      .filter((id) => id !== null)
      .join(' ') || undefined;
  return (
    <div className={styles.group} data-testid="filter-group" data-group={group.key}>
      <span id={labelId} className={styles.label}>
        {group.label}
      </span>
      <form method="get" action={group.action} className={styles.priceForm}>
        {group.hidden.map(([name, value]) => (
          <input key={`${name}=${value}`} type="hidden" name={name} value={value} />
        ))}
        <div role="group" aria-labelledby={labelId} className={styles.priceFields}>
          <PriceField field={group.from} testId="filter-price-from" describedBy={describedBy(group.from)} />
          <PriceField field={group.to} testId="filter-price-to" describedBy={describedBy(group.to)} />
        </div>
        {group.error === null ? null : (
          <p id={errorId} className={styles.priceError} data-testid="filter-price-error">
            {group.error}
          </p>
        )}
        {group.hint === null ? null : (
          <p id={hintId} className={styles.priceHint} data-testid="filter-price-hint">
            {group.hint}
          </p>
        )}
        <button type="submit" className={styles.priceApply} data-testid="filter-price-apply">
          {group.apply}
        </button>
      </form>
    </div>
  );
}

function FilterGroups({ view, variant }: { view: CategoryFiltersView; variant: Variant }) {
  return (
    <div className={styles.groups}>
      {view.groups.map((group) =>
        group.kind === 'price' ? (
          <FilterPriceGroup key={group.key} group={group} />
        ) : (
          <FilterGroupList key={group.key} group={group} variant={variant} />
        ),
      )}
    </div>
  );
}

/** A "Borrar filtros" text link; `testId` says which one: the strip's or a panel head's. */
function ClearLink({
  clear,
  testId,
  className,
}: {
  clear: CategoryFiltersView['clearAll'];
  testId: 'filter-remove-all' | 'filter-clear-all';
  className: string;
}) {
  return clear === null ? null : (
    <a href={clear.href} className={className} data-testid={testId}>
      {clear.label}
    </a>
  );
}

/**
 * The toolbar's "Filtros" button below 64rem (S19.5, row A-6): it opens the
 * sheet as a modal dialog through `command`, or as a popover through
 * `popovertarget` where the browser has no commands (US-17.9), so it needs no
 * script and changes no address.
 * "Filtros · n" with n selections, named "Filtros, n seleccionados". From 64rem,
 * and where popover is not supported, the stylesheet hides it.
 */
export function FilterSheetButton({ view }: { view: CategoryFiltersView }) {
  return (
    <button
      type="button"
      {...sheetCommand('show-modal')}
      popoverTarget={FILTER_SHEET_ID}
      className={styles.sheetButton}
      aria-label={view.button.label ?? undefined}
      data-testid="filter-sheet-button"
    >
      {view.button.text}
    </button>
  );
}

/**
 * The panel below 64rem (S19.5, row A-6; US-17.9): a native dialog named by its
 * h2, opened by FilterSheetButton as a modal where the browser has commands, else
 * as a popover, and closed by "Cerrar", Escape or a press outside, all by the
 * browser; no script, no state. Opening puts the focus on the h2. Its head holds
 * the h2 and "Cerrar"; "Borrar filtros" follows with a selection; then the
 * groups. Every layout rule is under :popover-open and [open]; without popover
 * support it is an inline card. Closed, it draws nothing from 64rem; an open one
 * stays drawn until it is closed.
 */
export function FilterSheet({ view }: { view: CategoryFiltersView }) {
  const headingId = useId();
  return (
    <dialog
      id={FILTER_SHEET_ID}
      popover="auto"
      closedby="any"
      className={styles.sheet}
      aria-labelledby={headingId}
      data-testid="filter-sheet"
    >
      <div className={styles.sheetHead}>
        <h2 id={headingId} className={`${styles.heading} ${styles.sheetTitle}`} tabIndex={-1} autoFocus>
          {view.heading}
        </h2>
        <button
          type="button"
          {...sheetCommand('close')}
          popoverTarget={FILTER_SHEET_ID}
          popoverTargetAction="hide"
          className={styles.sheetClose}
          data-testid="filter-sheet-close"
        >
          {view.close}
        </button>
      </div>
      <ClearLink clear={view.clearAll} testId="filter-clear-all" className={styles.sheetClear} />
      <FilterGroups view={view} variant="sheet" />
    </dialog>
  );
}

/**
 * The panel from 64rem (S15.5, S17.1, S19.5): an aside named by its h2, every
 * group open, sticky beside the results column; "Borrar filtros" ends its head
 * with one selection or more. Below 64rem the stylesheet hides it with display
 * none. No script.
 */
export function FilterColumn({ view }: { view: CategoryFiltersView }) {
  const headingId = useId();
  return (
    <aside className={styles.column} aria-labelledby={headingId} data-testid="filter-column">
      <div className={styles.columnHead}>
        <h2 id={headingId} className={styles.heading}>
          {view.heading}
        </h2>
        <ClearLink clear={view.clearAll} testId="filter-clear-all" className={styles.removeAll} />
      </div>
      <FilterGroups view={view} variant="column" />
    </aside>
  );
}

/**
 * The strip (S17.1, S19.5): "Quitar:", one remove chip per selection, brand
 * first and the price range last (S17.7), and "Borrar filtros" with two or more, drawn below 64rem only (from
 * 64rem the column's own carries it). The first child of the results column at
 * every width, outside the panel. Nothing with no selection. Links only.
 */
export function FilterStrip({ view }: { view: CategoryFiltersView }) {
  const labelId = useId();
  if (view.active === null) return null;
  return (
    <div className={styles.strip} data-testid="filter-active">
      <span id={labelId} className={styles.stripLabel}>
        {view.active.label}
      </span>
      <ul className={styles.list} aria-labelledby={labelId}>
        {view.active.chips.map((chip) => (
          <li key={chip.key}>
            <a
              href={chip.href}
              className={styles.chip}
              aria-label={chip.ariaLabel}
              data-testid="filter-active-remove"
              data-key={chip.key}
            >
              <span className={styles.name}>{chip.label}</span>
              <span className={styles.cross} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
      <ClearLink clear={view.removeAll} testId="filter-remove-all" className={styles.stripClear} />
    </div>
  );
}

/**
 * The left-out note: how many listed products the active filters left out for
 * holding no value. The Page notice look in the neutral tint; the page places it
 * under the toolbar. Not dismissible, so no state.
 */
export function FilterNote({ text }: { text: string }) {
  return (
    <p role="note" className={styles.note} data-testid="filter-note">
      {text}
    </p>
  );
}
