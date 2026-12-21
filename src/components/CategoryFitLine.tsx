import type { ReactNode } from 'react';

import styles from './CategoryFitLine.module.css';

export type CategoryFitLineState = 'fits' | 'none' | 'choose';

export type CategoryFitLineProps = {
  /** fits: a selected car with a compatible product; none: a selected car with none; choose: no car or an unrecognised one. */
  state: CategoryFitLineState;
  /** The finished lead sentence, without the check mark. */
  lead: string;
  /** The car action ("Cambiar" or "Elegir"), built by the page. */
  action: ReactNode;
};

/**
 * The category page's fit line (S19.5, row A-1): one state line under the title block, on the page's surface
 * with a hairline edge (S20.5), ink text and one car action (not drawn below 40rem with a recognised car). With a fit the lead starts with a check, a text mark
 * hidden from assistive technology; the words carry the meaning. Not a note and not a landmark. The page
 * decides the state and draws no line when the vehicle list is unavailable. Display strings only.
 */
export function CategoryFitLine({ state, lead, action }: CategoryFitLineProps) {
  return (
    <div className={styles.line} data-testid="category-fit-line" data-fit={state}>
      <span className={styles.lead}>
        {state === 'fits' ? (
          <span className={styles.check} aria-hidden="true">
            ✓
          </span>
        ) : null}
        {lead}
      </span>
      {action}
    </div>
  );
}
