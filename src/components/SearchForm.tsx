import { HeroSearchField, type HeroSearchLive } from './HeroSearchField';
import styles from './SearchForm.module.css';

export type SearchFormVariant = 'hero' | 'page' | 'header' | 'bar';

export type SearchFormProps = {
  /**
   * hero: the home's big box (S19.3); page: the /buscar panel; header: the site header's field (T5.4.5);
   * bar: the field of the bar the header's Search button opens (S20.3).
   */
  variant: SearchFormVariant;
  /** Where the form submits: SEARCH_PATH, passed by the page. */
  action: string;
  /** Search.formLabel: the accessible name of the role="search" landmark. */
  formLabel: string;
  /** The label of hero (visually hidden) and page; the accessible name of the field on header and bar. */
  fieldLabel: string;
  /** The submit button text. */
  button: string;
  /** Finished hint text tied to the field by aria-describedby. Null renders none (header, bar). */
  hint: string | null;
  /** The cleaned term, page variant only. The others never echo a term. */
  value: string | null;
  /**
   * The selected car's slug (S5.7). When set the form submits one hidden `coche` field, so the
   * choice survives the search without script; null or omitted adds none.
   */
  car?: string | null;
  /**
   * The field's placeholder. Every form but the page's passes one; null or omitted renders no
   * placeholder attribute. Never the term.
   */
  placeholder?: string | null;
  /**
   * The home's live results (S19.4), honoured on the hero only: with script the hero field becomes
   * HeroSearchField's combobox. The server markup is the same with or without it. Null or omitted,
   * and on the other variants, nothing changes.
   */
  live?: HeroSearchLive | null;
};

// Test ids per presentation. The hero keeps the ids the home page always had.
const TEST_IDS: Record<SearchFormVariant, { form: string; input: string; button: string }> = {
  hero: { form: 'home-search', input: 'home-search-input', button: 'home-search-button' },
  page: { form: 'search-form', input: 'search-input', button: 'search-button' },
  header: { form: 'header-search', input: 'header-search-input', button: 'header-search-button' },
  bar: { form: 'header-bar-search', input: 'header-bar-search-input', button: 'header-bar-search-button' },
};

/**
 * The one search form: a native GET form that works without JavaScript, in four
 * presentations. A placeholder only when one is passed. Display strings only.
 */
export function SearchForm({
  variant,
  action,
  formLabel,
  fieldLabel,
  button,
  hint,
  value,
  car = null,
  placeholder = null,
  live = null,
}: SearchFormProps) {
  // Per variant: the header's two forms and a page form share one document.
  const inputId = `search-${variant}-q`;
  const hintId = `search-${variant}-hint`;
  const ids = TEST_IDS[variant];
  // The page and hero forms own the page's search: they have a label, and the header hides its field for them.
  const ownsPage = variant === 'hero' || variant === 'page';

  return (
    <form
      role="search"
      method="get"
      action={action}
      aria-label={formLabel}
      className={`${styles.form} ${styles[variant]}`}
      data-testid={ids.form}
      data-search-page={ownsPage ? '' : undefined}
    >
      {ownsPage ? (
        <label htmlFor={inputId} className={styles.label}>
          {fieldLabel}
        </label>
      ) : null}
      {car === null ? null : <input type="hidden" name="coche" value={car} />}
      <div className={styles.row}>
        {/* The drawn magnifier (S19.3 D7, S20.3): an empty decorative span, first in the box. */}
        {variant === 'hero' || variant === 'header' ? <span className={styles.glyph} aria-hidden="true" /> : null}
        {variant === 'hero' && live !== null ? (
          // The same input attributes, in the same order, as the plain field below (S19.4 AC 19).
          <HeroSearchField
            input={{
              id: inputId,
              type: 'search',
              name: 'q',
              maxLength: 100,
              autoComplete: 'off',
              placeholder: placeholder === null || placeholder === '' ? undefined : placeholder,
              enterKeyHint: 'search',
              'aria-describedby': hint === null ? undefined : hintId,
              className: styles.input,
              'data-testid': ids.input,
            }}
            live={live}
          />
        ) : (
        <input
          id={inputId}
          type="search"
          name="q"
          maxLength={100}
          autoComplete="off"
          placeholder={placeholder === null || placeholder === '' ? undefined : placeholder}
          enterKeyHint="search"
          defaultValue={variant === 'page' ? (value ?? undefined) : undefined}
          aria-label={ownsPage ? undefined : fieldLabel}
          aria-describedby={hint === null ? undefined : hintId}
          // The bar's dialog gives its field the focus when it opens; no other form asks for it.
          autoFocus={variant === 'bar'}
          className={styles.input}
          data-testid={ids.input}
        />
        )}
        <button type="submit" className={styles.button} data-testid={ids.button}>
          {button}
        </button>
      </div>
      {hint === null ? null : (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
    </form>
  );
}
