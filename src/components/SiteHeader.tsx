import { CarControl, type CarControlProps } from './CarControl';
import { SearchBar, SearchBarButton, type SearchBarProps } from './SearchBar';
import { SearchForm } from './SearchForm';
import styles from './SiteHeader.module.css';
import { ThemeSwitch } from './ThemeSwitch';

/** The header's search part as finished strings: the same for the field and for the bar. */
export type HeaderSearch = SearchBarProps;

/**
 * The public header, one row (S20.3): the site name, the search part, the car slot and the
 * theme switch. Everything arrives as props: components never read configuration.
 *
 * The search part is the same markup on every page, the field's form and the button that opens
 * the bar; the stylesheet shows the one the page and the width call for. `search` is null only
 * where a caller wants none. The bar comes after the row, so where a browser cannot open it, it
 * can be drawn as a second one.
 *
 * `car` is the car control (S5.7); null or absent leaves its slot empty, as on the picker page,
 * which is the picker itself. The slot is drawn either way, so nothing beside it moves.
 * `homeHref` is the site-name link target, finished by the caller (`/` or `/?coche=<slug>`); a
 * plain anchor, so a change of car is a full load (D8). `themeLabel` is the theme switch's
 * accessible name (#398).
 */
export function SiteHeader({
  siteName,
  homeHref,
  search,
  car = null,
  themeLabel,
}: {
  siteName: string;
  homeHref: string;
  search: HeaderSearch | null;
  car?: CarControlProps | null;
  themeLabel: string;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <a className={styles.name} data-testid="site-header-link" href={homeHref}>
          {siteName}
        </a>
        {search === null ? null : (
          <>
            <div className={styles.field}>
              <SearchForm
                variant="header"
                action={search.action}
                formLabel={search.formLabel}
                fieldLabel={search.fieldLabel}
                placeholder={search.placeholder}
                button={search.button}
                hint={null}
                value={null}
                car={search.car}
              />
            </div>
            <SearchBarButton label={search.fieldLabel} text={search.button} />
          </>
        )}
        <div className={styles.car}>{car === null ? null : <CarControl {...car} />}</div>
        <ThemeSwitch label={themeLabel} />
      </div>
      {search === null ? null : <SearchBar {...search} />}
    </header>
  );
}
