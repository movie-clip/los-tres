import { dialogCommand } from './dialog-command';
import styles from './SearchBar.module.css';
import { SearchBarCloseOnLeave } from './SearchBarCloseOnLeave';
import { SearchForm } from './SearchForm';

/** The bar's id: the opening button and the close button name it. One bar per page. */
export const SEARCH_BAR_ID = 'header-search-bar';

/**
 * The header's Search button (S20.3): it opens the bar as a modal dialog through `command`, or
 * as a popover through `popovertarget` where the browser has no commands, so it needs no
 * script. Its word shows from 40rem; its accessible name is the field's. The stylesheet shows
 * it below 47.5rem, and at every width on a page that carries its own search form.
 */
export function SearchBarButton({ label, text }: { label: string; text: string }) {
  return (
    <button
      type="button"
      {...dialogCommand(SEARCH_BAR_ID, 'show-modal')}
      popoverTarget={SEARCH_BAR_ID}
      aria-haspopup="dialog"
      aria-label={label}
      className={styles.open}
      data-testid="search-bar-open"
    >
      <span className={styles.glyph} aria-hidden="true" />
      <span className={styles.word}>{text}</span>
    </button>
  );
}

export type SearchBarProps = {
  action: string;
  formLabel: string;
  /** The accessible name of the bar and of its field. */
  fieldLabel: string;
  placeholder: string;
  button: string;
  closeLabel: string;
  /** The selected car's slug, sent with the search; null sends none. */
  car: string | null;
};

/**
 * The search bar over the header (S20.3): a native dialog holding its close button and the
 * search form, opened by SearchBarButton and closed by its button, Escape or a press outside,
 * all by the browser; no script, no state, no live results. Opening puts the focus in the
 * field, which a loaded page always draws empty. Where popover is not supported the stylesheet
 * draws it as the header's second row instead, below 47.5rem. The one script beside it closes
 * the bar when the page is left (D-41).
 */
export function SearchBar({ action, formLabel, fieldLabel, placeholder, button, closeLabel, car }: SearchBarProps) {
  return (
    <>
      <dialog
        id={SEARCH_BAR_ID}
        popover="auto"
        closedby="any"
        className={styles.bar}
        aria-label={fieldLabel}
        data-testid="search-bar"
      >
        <div className={styles.inner}>
          <button
            type="button"
            {...dialogCommand(SEARCH_BAR_ID, 'close')}
            popoverTarget={SEARCH_BAR_ID}
            popoverTargetAction="hide"
            className={styles.close}
            aria-label={closeLabel}
            data-testid="search-bar-close"
          >
            <span className={styles.back} aria-hidden="true" />
          </button>
          <SearchForm
            variant="bar"
            action={action}
            formLabel={formLabel}
            fieldLabel={fieldLabel}
            placeholder={placeholder}
            button={button}
            hint={null}
            value={null}
            car={car}
          />
        </div>
      </dialog>
      <SearchBarCloseOnLeave barId={SEARCH_BAR_ID} />
    </>
  );
}
