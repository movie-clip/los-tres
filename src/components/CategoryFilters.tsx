import { useId } from 'react';

import { splitOverflow } from './BrandChips';
import styles from './CategoryFilters.module.css';

/** One option of a group: a link that sets its value, or clears it when selected. */
export type FilterOptionView = {
  /** A stable React key, the option's URL value. Never shown. */
  key: string;
  /** Link target, finished. */
  href: string;
  /** The written value, for example "5W-30" or "4,5 l". */
  label: string;
  /** Formatted product count, for example "3". */
  count: string;
  /** The full accessible name; it begins with the visible value. */
  ariaLabel: string;
  selected: boolean;
};

/** One drawn group: its label, the "all" chip and the options in display order. */
export type FilterGroupView = {
  /** The group key, also the `data-group` value: viscosity, volume or acea. */
  key: string;
  /** Visible label, for example "Viscosidad SAE". */
  label: string;
  /** The first chip, for example "Cualquier viscosidad". Selected when the group holds no selection. */
  all: { href: string; label: string; selected: boolean };
  options: FilterOptionView[];
  /**
   * The line drawn in place of the chips, "Sin opciones con tu selección.", when the
   * group holds no selection and no option (D-1); null otherwise, and the chips draw.
   */
  noOptions: string | null;
  /** Summary text of the overflow control in each render, for example "Más viscosidades (4)". */
  moreLabels: { bar: string; column: string };
};

/** One remove chip of the active filters strip. */
export type FilterRemoveView = { key: string; href: string; label: string; ariaLabel: string };

/** The one view model the bar and the column both render. */
export type CategoryFiltersView = {
  /** "Filtros". */
  heading: string;
  /** The count chip, for example "1 seleccionado". Null with no selection: no chip. */
  selectedText: string | null;
  /** Drawn groups, in group order. Never empty: the page renders nothing without a group. */
  groups: FilterGroupView[];
  /** The strip of the closed bar: its label ("Quitar:") and one chip per selection. Null with no selection. */
  active: { label: string; chips: FilterRemoveView[] } | null;
  /** "Quitar todos", only with two or more selections. */
  removeAll: { href: string; label: string; ariaLabel: string } | null;
};

/** How many options of a group sit in the bar's row before the rest go behind the "more" control. */
export const VISIBLE_FILTER_OPTIONS_BAR = 8;

/** The same, in the narrower column from 64rem. */
export const VISIBLE_FILTER_OPTIONS_COLUMN = 6;

type Variant = 'bar' | 'column';

const VISIBLE: Record<Variant, number> = {
  bar: VISIBLE_FILTER_OPTIONS_BAR,
  column: VISIBLE_FILTER_OPTIONS_COLUMN,
};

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
 * One group as a list named by its visible label: the "all" chip, the options in
 * the row, then the rest behind a native details, open on load when the selected
 * option is inside it; one hidden option is drawn in the row instead (D-6). A group
 * with nothing to choose shows its label and one text line, no list (D-1). Both
 * renders draw groups only through this.
 */
function FilterGroupList({ group, variant }: { group: FilterGroupView; variant: Variant }) {
  const labelId = useId();
  const { shown, more } = splitOverflow(group.options, VISIBLE[variant]);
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
          <li>
            <a
              href={group.all.href}
              className={group.all.selected ? `${styles.chip} ${styles.selected}` : styles.chip}
              aria-current={group.all.selected ? 'true' : undefined}
              data-testid="filter-option-all"
            >
              {group.all.selected ? <span className={styles.check} aria-hidden="true" /> : null}
              <span className={styles.name}>{group.all.label}</span>
            </a>
          </li>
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
 * The filters below 64rem (S15.5): a full-width card holding a native details,
 * whose summary is "Filtros" with the count chip, and, while it is closed, the
 * strip of remove chips. From 64rem the stylesheet hides it with display none,
 * so it is out of the accessibility tree and the Tab order. No script.
 */
export function FilterBar({ view }: { view: CategoryFiltersView }) {
  const stripLabelId = useId();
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
      {view.active === null ? null : (
        <div className={styles.strip} data-testid="filter-active">
          <span id={stripLabelId} className={styles.stripLabel}>
            {view.active.label}
          </span>
          <ul className={styles.list} aria-labelledby={stripLabelId}>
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
      )}
    </div>
  );
}

/**
 * The filters from 64rem (S15.5): an aside named by its h2, every group open,
 * sticky beside the results column. Below 64rem the stylesheet hides it with
 * display none. No script.
 */
export function FilterColumn({ view }: { view: CategoryFiltersView }) {
  const headingId = useId();
  return (
    <aside className={styles.column} aria-labelledby={headingId} data-testid="filter-column">
      <div className={styles.columnHead}>
        <div className={styles.headingRow}>
          <h2 id={headingId} className={styles.heading}>
            {view.heading}
          </h2>
          <CountChip text={view.selectedText} />
        </div>
        <RemoveAll removeAll={view.removeAll} />
      </div>
      <FilterGroups view={view} variant="column" />
    </aside>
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
