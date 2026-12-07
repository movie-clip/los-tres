'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from 'react';

import type { SearchPanelAnswer } from '@/server/catalogue/search-panel';

import { CategoryIllustration, toIllustrationKey } from './CategoryIllustration';
import styles from './HeroSearchField.module.css';
import { createLiveSearch, fetchPanelAnswer, rowHref, type LiveSearch, type LiveView } from './live-search';
import { panelKeyAction, slashShortcutApplies } from './search-panel-keys';

/** What the home page hands the hero field for the live panel (S19.4, 04-design § Client). */
export type HeroSearchLive = {
  /** SEARCH_PANEL_PATH, relative. */
  endpoint: string;
  /** selectedSlug(car): the slug the form's hidden `coche` carries; null for none or unrecognised. Never sent. */
  car: string | null;
  /** Finished strings: the field reads no message file (AC 63). */
  strings: { listLabel: string; categories: string; products: string; from: string; failed: string; shortcut: string };
};

/** The hero input's own attributes, as SearchForm renders them without script, in the same order. */
export type HeroInputAttributes = {
  id: string;
  type: 'search';
  name: 'q';
  maxLength: number;
  autoComplete: 'off';
  placeholder: string | undefined;
  enterKeyHint: 'search';
  'aria-describedby': string | undefined;
  className: string;
  'data-testid': string;
};

const LISTBOX_ID = 'search-hero-listbox';
const optionId = (index: number) => `search-hero-option-${index}`;

const subscribeNever = () => () => {};

type Row =
  | { kind: 'category'; path: string; slug: string; name: string; meta: string; priceText: string }
  | { kind: 'product'; path: string; slug: string; name: string; meta: string; priceText: string };

function rowsOf(answer: SearchPanelAnswer): { categories: Row[]; products: Row[] } {
  return {
    categories: answer.categories.map((row) => ({
      kind: 'category',
      path: row.path,
      slug: row.slug,
      name: row.name,
      meta: row.countText,
      priceText: row.priceText,
    })),
    products: answer.products.map((row) => ({
      kind: 'product',
      path: row.path,
      slug: row.categorySlug,
      name: row.title,
      meta: row.metaText,
      priceText: row.priceText,
    })),
  };
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * The home hero's search field with live results (S19.4). Before script, and on the server, it is
 * the plain input SearchForm always drew and nothing else (AC 19). With script it becomes an
 * editable combobox: a panel of matching categories and products hangs under the box, the keys
 * walk it with focus staying in the field, a hidden status says the number of rows, and "/" on the
 * page focuses the field. Every rule lives in the pure live-search.ts and search-panel-keys.ts.
 */
export function HeroSearchField({ input, live }: { input: HeroInputAttributes; live: HeroSearchLive }) {
  // False on the server and while hydrating, true after (the HomeCarAction switch).
  const scripted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const [view, setView] = useState<LiveView>({ kind: 'closed' });
  const [highlight, setHighlight] = useState<number | null>(null);
  // Escape and Tab close the panel without dropping the held answer; typing or focus reopens it.
  const [dismissed, setDismissed] = useState(false);
  const fieldRef = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<LiveSearch | null>(null);
  const { endpoint } = live;

  useEffect(() => {
    let shownAnswer: SearchPanelAnswer | null = null;
    const search = createLiveSearch({
      fetchAnswer: (term, signal) => fetchPanelAnswer(endpoint, term, signal),
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      onView: (next) => {
        const answer = next.kind === 'answer' ? next.answer : null;
        // A new answer or a closed panel starts with no highlight; a busy mark on the same answer keeps it.
        if (answer === null || answer !== shownAnswer) setHighlight(null);
        shownAnswer = answer;
        setView(next);
      },
    });
    searchRef.current = search;

    const field = fieldRef.current;
    // Text typed before the script ran counts as typed (04-design § Client).
    if (field !== null && document.activeElement === field) {
      search.focus();
      if (field.value !== '') search.input(field.value);
    }

    const onDocumentKey = (event: KeyboardEvent) => {
      const applies = slashShortcutApplies({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        isComposing: event.isComposing,
        defaultPrevented: event.defaultPrevented,
        targetEditable: isEditable(event.target),
        dialogOpen: document.querySelector('dialog[open]') !== null,
      });
      if (!applies || field === null) return;
      event.preventDefault();
      field.focus();
      const end = field.value.length;
      field.setSelectionRange(end, end);
    };
    document.addEventListener('keydown', onDocumentKey);

    return () => {
      document.removeEventListener('keydown', onDocumentKey);
      search.dispose();
      searchRef.current = null;
    };
  }, [endpoint]);

  const answer = view.kind === 'answer' ? view.answer : null;
  const groups = answer === null ? null : rowsOf(answer);
  const rows = groups === null ? [] : [...groups.categories, ...groups.products];
  const open = view.kind !== 'closed' && !dismissed;
  const listed = open && rows.length > 0;
  const active = listed && highlight !== null && highlight < rows.length ? highlight : null;

  // A highlighted row scrolls into view if the page has it clipped.
  useEffect(() => {
    if (active === null) return;
    document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const result = panelKeyAction(
      { open, rows: rows.length, highlight: active, held: answer !== null },
      { key: event.key, isComposing: event.nativeEvent.isComposing },
    );
    if (result.preventDefault) event.preventDefault();
    if (result.open !== open) setDismissed(!result.open);
    setHighlight(result.highlight);
    if (result.act === 'open-row' && result.highlight !== null) {
      document.getElementById(optionId(result.highlight))?.click();
    }
  };

  let status = '';
  if (open && answer !== null) status = answer.summary;
  else if (open && view.kind === 'failed') status = live.strings.failed;

  // Option ids count the categories first, then the products (04-design § Client).
  const renderGroup = (key: 'categories' | 'products', heading: string, groupRows: Row[], first: number) => {
    if (groupRows.length === 0) return null;
    const headingId = `search-hero-group-${key}`;
    return (
      <div role="group" aria-labelledby={headingId} className={styles.group}>
        <div id={headingId} role="presentation" className={styles.heading}>
          {heading}
        </div>
        {groupRows.map((row, offset) => {
          const at = first + offset;
          return (
            <a
              key={row.path}
              id={optionId(at)}
              role="option"
              aria-selected={at === active ? true : undefined}
              tabIndex={-1}
              href={rowHref(row.path, live.car)}
              className={styles.option}
              data-kind={row.kind}
              data-testid="home-live-option"
            >
              <span className={styles.art} aria-hidden="true">
                <CategoryIllustration illustration={toIllustrationKey(row.slug)} />
              </span>
              <span className={styles.text}>
                <span className={styles.name}>{row.name}</span>
                <span className={styles.meta}>{row.meta}</span>
              </span>
              <span className={styles.price}>
                {row.kind === 'category' ? <span className={styles.from}>{live.strings.from}</span> : null}
                <span className={styles.amount}>{row.priceText}</span>
              </span>
            </a>
          );
        })}
      </div>
    );
  };

  // One tree shape before and after script, so hydration keeps the same input element (and its
  // text and focus); the combobox attributes and the extra parts exist only with script.
  return (
    <>
      <input
        {...input}
        ref={fieldRef}
        role={scripted ? 'combobox' : undefined}
        aria-autocomplete={scripted ? 'list' : undefined}
        aria-expanded={scripted ? listed : undefined}
        aria-controls={scripted ? LISTBOX_ID : undefined}
        aria-activedescendant={scripted && active !== null ? optionId(active) : undefined}
        aria-keyshortcuts={scripted ? '/' : undefined}
        onFocus={() => {
          setDismissed(false);
          searchRef.current?.focus();
        }}
        onBlur={() => {
          setHighlight(null);
          searchRef.current?.blur();
        }}
        onChange={(event) => {
          setHighlight(null);
          setDismissed(false);
          searchRef.current?.input(event.currentTarget.value);
        }}
        onKeyDown={onKeyDown}
      />
      {scripted ? (
        <span className={styles.keyCap} aria-hidden="true" data-testid="home-live-keycap">
          {live.strings.shortcut}
        </span>
      ) : null}
      {scripted ? (
        <span role="status" className={styles.status} data-testid="home-live-status">
          {status}
        </span>
      ) : null}
      {scripted && open ? (
        // A pointer press in the panel never takes focus from the field, so a row press lands (AC 38, 44).
        <div className={styles.panel} data-testid="home-live-panel" onMouseDown={(event) => event.preventDefault()}>
          {listed && groups !== null ? (
            <div
              id={LISTBOX_ID}
              role="listbox"
              aria-label={live.strings.listLabel}
              aria-busy={view.kind === 'answer' && view.busy ? true : undefined}
            >
              {renderGroup('categories', live.strings.categories, groups.categories, 0)}
              {renderGroup('products', live.strings.products, groups.products, groups.categories.length)}
            </div>
          ) : (
            <div className={styles.line} data-testid="home-live-line">
              {answer !== null ? answer.summary : live.strings.failed}
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}
