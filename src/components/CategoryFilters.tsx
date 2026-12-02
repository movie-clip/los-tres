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
  /** The group key, also the `data-group` value: brand, viscosity, volume or acea. */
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
  visible: { bar: number; column: number };
  /** Summary text of the overflow control in each render, for example "Más viscosidades (4)". */
  moreLabels: { bar: string; column: string };
};

/** One remove chip of the strip; `key` is brand or an attribute key. */
export type FilterRemoveView = { key: string; href: string; label: string; ariaLabel: string };

/** The one view model the bar, the column and the strip all render. */
export type CategoryFiltersView = {
  /** "Filtros". */
  heading: string;
  /** The count chip, for example "2 seleccionados", brand counted. Null with no selection: no chip. */
  selectedText: string | null;
  /** Drawn groups, brand first, in group order. Never empty: with no group there is no view. */
  groups: FilterGroupView[];
  /** The strip: its label ("Quitar:") and one chip per selection. Null with no selection. */
  active: { label: string; chips: FilterRemoveView[] } | null;
  /** "Quitar todos", only with two or more selections. */
  removeAll: { href: string; label: string; ariaLabel: string } | null;
};

/** How many brand options sit in the row before "Más marcas (n)", in both renders (A-2). */
export const VISIBLE_BRAND_OPTIONS = 6;

/** How many options of an attribute group sit in the bar's row before the rest go behind the "more" control. */
export const VISIBLE_FILTER_OPTIONS_BAR = 8;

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

type Variant = 'bar' | 'column';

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

function CountChip({ text }: { text: string | null }) {
  return text === null ? null : <span className={styles.countChip}>{text}</span>;
}

function RemoveAll({ removeAll }: { removeAll: CategoryFiltersView['removeAll'] }) {
  return removeAll === null ? null : (
    <a
      href={removeAll.href}
      className={styles.removeAll}
      aria-label={removeAll.ariaLabel}
      data-testid="filter-remove-all"
    >
      {removeAll.label}
    </a>
  );
}

/**
 * The panel below 64rem (S15.5, S17.1): a full-width card holding a native
 * details, closed on every load, whose summary is "Filtros" with the count chip.
 * From 64rem the stylesheet hides it with display none, so it is out of the
 * accessibility tree and the Tab order. No script.
 */
export function FilterBar({ view }: { view: CategoryFiltersView }) {
  return (
    <div className={styles.bar} data-testid="filter-bar">
      <details className={styles.barDetails}>
        <summary className={styles.barSummary} data-testid="filter-bar-summary">
          <span className={styles.barLabel}>{view.heading}</span>
          <CountChip text={view.selectedText} />
          <span className={styles.barChevron} aria-hidden="true" />
        </summary>
        <div className={styles.barBody}>
          <FilterGroups view={view} variant="bar" />
        </div>
      </details>
    </div>
  );
}

/**
 * The panel from 64rem (S15.5, S17.1): an aside named by its h2, every group
 * open, sticky beside the results column. Below 64rem the stylesheet hides it
 * with display none. Clearing every filter is the strip's, not the column's. No
 * script.
 */
export function FilterColumn({ view }: { view: CategoryFiltersView }) {
  const headingId = useId();
  return (
    <aside className={styles.column} aria-labelledby={headingId} data-testid="filter-column">
      <div className={styles.columnHead}>
        <h2 id={headingId} className={styles.heading}>
          {view.heading}
        </h2>
        <CountChip text={view.selectedText} />
      </div>
      <FilterGroups view={view} variant="column" />
    </aside>
  );
}

/**
 * The strip (S17.1): "Quitar:", one remove chip per selection, brand first, and
 * "Quitar todos" with two or more. The first child of the results column at
 * every width, outside the panel, so opening the bar never hides it. Nothing
 * with no selection. Links only, no script.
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
      <RemoveAll removeAll={view.removeAll} />
    </div>
  );
}

/**
 * The left-out note: how many listed products the active filters left out for
 * holding no value. The Page notice look in the neutral tint; the page places it
 * under the results panel. Not dismissible, so no state.
 */
export function FilterNote({ text }: { text: string }) {
  return (
    <p role="note" className={styles.note} data-testid="filter-note">
      {text}
    </p>
  );
}
