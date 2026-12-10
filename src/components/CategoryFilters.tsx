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

/** One drawn group: its label and the options in display order. No "all" option (D-6). */
export type FilterGroupView = {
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

/** One remove chip of the strip; `key` is brand or an attribute key. */
export type FilterRemoveView = { key: string; href: string; label: string; ariaLabel: string };

/** A "Borrar filtros" link: the listing with no brand and no attribute, sort and car kept, page dropped. */
export type FilterClearView = { href: string; label: string };

/** The one view model the sheet, the column and the strip all render (S19.5, 05-design C3). */
export type CategoryFiltersView = {
  /** "Filtros": the column's h2 and the sheet's h2. */
  heading: string;
  /** Drawn groups, brand, then the attributes, then Tienda last when it draws, in group order. Never empty: with no group there is no view. */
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

/** The sheet's id: the button's popovertarget and "Cerrar" name it. One sheet per page. */
export const FILTER_SHEET_ID = 'category-filter-sheet';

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
 * group of both renders, brand included, is drawn only through this.
 */
function FilterGroupList({ group, variant }: { group: FilterGroupView; variant: Variant }) {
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

function FilterGroups({ view, variant }: { view: CategoryFiltersView; variant: Variant }) {
  return (
    <div className={styles.groups}>
      {view.groups.map((group) => (
        <FilterGroupList key={group.key} group={group} variant={variant} />
      ))}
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
 * sheet through `popovertarget`, so it needs no script and changes no address.
 * "Filtros · n" with n selections, named "Filtros, n seleccionados". From 64rem,
 * and where popover is not supported, the stylesheet hides it.
 */
export function FilterSheetButton({ view }: { view: CategoryFiltersView }) {
  return (
    <button
      type="button"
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
 * The panel below 64rem (S19.5, row A-6): a native popover sheet named by its
 * h2, opened by FilterSheetButton and closed by "Cerrar", Escape or a tap
 * outside, all by the browser; no script, no state. Its head holds the h2 and
 * "Cerrar"; "Borrar filtros" follows with a selection; then the groups. Every
 * layout rule is under :popover-open; without popover support it is an inline
 * card. From 64rem the stylesheet hides it.
 */
export function FilterSheet({ view }: { view: CategoryFiltersView }) {
  const headingId = useId();
  return (
    <section
      id={FILTER_SHEET_ID}
      popover="auto"
      className={styles.sheet}
      aria-labelledby={headingId}
      data-testid="filter-sheet"
    >
      <div className={styles.sheetHead}>
        <h2 id={headingId} className={styles.heading}>
          {view.heading}
        </h2>
        <button
          type="button"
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
    </section>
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
 * first, and "Borrar filtros" with two or more, drawn below 64rem only (from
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
