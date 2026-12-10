'use client';

import { useEffect, useRef, useState } from 'react';

import { CategoryIllustration } from './CategoryIllustration';
import type { CompareStrings } from './compare-copy';
import {
  compareLines,
  fillSlots,
  revealScrollDelta,
  type CompareLineKey,
  type ComparePage,
  type CompareRecord,
} from './compare-view';
import { GoLink } from './GoLink';
import styles from './CompareView.module.css';

type ViewStrings = CompareStrings['view'];

export type CompareColumnHeadProps = {
  record: CompareRecord;
  strings: ViewStrings;
  /** The page's name-link template, `{slug}` to fill; it keeps the current car (A4). */
  productHref: string;
  /** "Quitar" is drawn with three picks only (AC 45). */
  removable: boolean;
  onRemove: (slug: string) => void;
};

/**
 * One product's column head, with no hook: the drawing, the brand, the name linked to the product page, the
 * size, "Ir ↗" (the card's own /go anchor, GoLink, AC 43, 44) and, with three picks, "Quitar".
 */
export function CompareColumnHead({
  record,
  strings,
  productHref,
  removable,
  onRemove,
}: CompareColumnHeadProps) {
  return (
    <th scope="col" className={styles.head}>
      <span className={styles.well} aria-hidden="true">
        <CategoryIllustration illustration={record.illustration} />
      </span>
      {record.brand === null ? null : (
        <span className={styles.brand}>{record.brand}</span>
      )}
      <a
        href={fillSlots(productHref, { slug: record.slug })}
        className={styles.name}
      >
        {record.title}
      </a>
      {record.oil?.volumeText == null ? null : (
        <span className={styles.size}>{record.oil.volumeText}</span>
      )}
      <GoLink
        href={record.goHref}
        accessibleName={fillSlots(strings.goName, { shop: record.shopName })}
        label={strings.go}
        className={styles.go}
        testId="compare-go"
      />
      {removable ? (
        <button
          type="button"
          className={styles.remove}
          data-testid="compare-remove"
          aria-label={fillSlots(strings.removeName, { title: record.title })}
          onClick={() => onRemove(record.slug)}
        >
          {strings.remove}
        </button>
      ) : null}
    </th>
  );
}

const WIN_KEYS = {
  'best-price': true,
  'per-litre': true,
  shops: true,
  approvals: true,
} as const;

function CellValue({
  line,
  pick,
  strings,
}: {
  line: CompareLineKey;
  pick: CompareRecord;
  strings: ViewStrings;
}) {
  const oil = pick.oil;
  switch (line) {
    case 'best-price':
      return (
        <>
          <span className={styles.price}>{pick.priceText}</span>
          <span className={styles.sub}>
            {fillSlots(strings.atShop, { shop: pick.shopName })}
          </span>
        </>
      );
    case 'per-litre':
      return oil?.perLitreText == null ? null : (
        <span className={styles.price}>
          <span aria-hidden="true">{oil.perLitreText.text}</span>
          <span className={styles.hidden}>{oil.perLitreText.spoken}</span>
        </span>
      );
    case 'shops':
      return <span className={styles.count}>{pick.shopCountText}</span>;
    case 'viscosity':
      return <span>{oil?.viscosity}</span>;
    case 'acea':
      return <span>{oil?.aceaText}</span>;
    case 'type':
      return <span>{oil?.oilTypeText}</span>;
    case 'approvals':
      return oil?.approvals == null ? null : (
        <>
          <span className={styles.count}>{oil.approvalsCountText}</span>
          <ul className={styles.list}>
            {oil.approvals.map((approval) => (
              <li key={approval}>{approval}</li>
            ))}
          </ul>
        </>
      );
  }
}

/**
 * CR-8: a control focused in a product column is scrolled clear of the sticky label column. Chromium's own focus
 * scroll leaves a partly visible control where it is (Shift+Tab), so scroll-padding alone does not cure it.
 * #640 S6: the right edge too; the rule is revealScrollDelta, this only measures and applies.
 * Layout only: no request, no storage, no log.
 */
function revealBesideLabels(region: HTMLElement, target: EventTarget) {
  if (!(target instanceof HTMLElement) || target === region) return;
  const corner = region.querySelector('th');
  if (corner === null) return;
  const box = region.getBoundingClientRect();
  const control = target.getBoundingClientRect();
  const delta = revealScrollDelta({
    labelRight: corner.getBoundingClientRect().right,
    regionRight: box.left + region.clientLeft + region.clientWidth,
    targetLeft: control.left,
    targetRight: control.right,
  });
  if (delta !== 0) region.scrollLeft += delta;
}

export type CompareViewProps = {
  page: ComparePage;
  /** Two or three, in tick order. */
  picks: readonly CompareRecord[];
  strings: ViewStrings;
  onRemove: (slug: string) => void;
  /** Escape or "Cerrar": the tray unmounts the view and focuses "Comparar →" (AC 59). */
  onClose: () => void;
};

/**
 * S19.7: "Cara a cara" (AC 32 to 46, 56 to 61), a native modal dialog mounted only while open, on the car picker's
 * pattern: showModal on mount, the page scroll locked and restored, focus on the title, Escape and "Cerrar" close.
 * One real table in a sideways scroll region; a winner has its tint, its words and, on counts, a bold number.
 */
export function CompareView({
  page,
  picks,
  strings,
  onRemove,
  onClose,
}: CompareViewProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [removed, setRemoved] = useState('');

  // The cleanup does not call close(): the element is leaving the document, and a close event would reach onClose.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (!dialog.open) dialog.showModal();
    titleRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const count = picks.length;
  const lines = compareLines(picks, page.attributes);
  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-modal="true"
      aria-label={strings.name[count]}
      data-testid="compare-view"
      onClose={onClose}
    >
      <div className={styles.top}>
        <div className={styles.topRow}>
          <h2
            ref={titleRef}
            tabIndex={-1}
            className={styles.title}
            data-testid="compare-view-title"
          >
            {strings.title}
          </h2>
          <button
            type="button"
            className={styles.close}
            aria-label={strings.closeName}
            data-testid="compare-view-close"
            onClick={() => dialogRef.current?.close()}
          >
            {strings.close}
            <span className={styles.cross} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className={styles.body}>
        <p className={styles.meta}>{strings.count[count]}</p>
        {page.shopFilterOn ? (
          <div className={styles.note} role="note">
            {strings.shopFilterNote}
          </div>
        ) : null}
        <p className={styles.hidden} role="status">
          {removed}
        </p>
        <div
          className={styles.scroll}
          role="region"
          tabIndex={0}
          aria-label={strings.tableName}
          onFocus={(event) =>
            revealBesideLabels(event.currentTarget, event.target)
          }
        >
          <table className={styles.table}>
            <caption className={styles.hidden}>{strings.tableName}</caption>
            <thead>
              <tr>
                <th scope="col" className={styles.corner}>
                  <span className={styles.hidden}>{strings.cornerHead}</span>
                </th>
                {picks.map((pick) => (
                  <CompareColumnHead
                    key={pick.slug}
                    record={pick}
                    strings={strings}
                    productHref={page.productHref}
                    removable={count === 3}
                    onRemove={(slug) => {
                      setRemoved(
                        fillSlots(strings.removed, { title: pick.title }),
                      );
                      onRemove(slug);
                      titleRef.current?.focus();
                    }}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr
                  key={line.key}
                  data-testid="compare-line"
                  data-line={line.key}
                >
                  <th scope="row" className={styles.label}>
                    {strings.lines[line.key]}
                  </th>
                  {line.cells.map((cell, index) => (
                    <td
                      key={picks[index].slug}
                      className={styles.cell}
                      data-testid="compare-cell"
                      data-winner={cell.winner ? 'true' : 'false'}
                    >
                      {cell.held ? (
                        <CellValue
                          line={line.key}
                          pick={picks[index]}
                          strings={strings}
                        />
                      ) : (
                        <span className={styles.missing}>
                          {strings.missing}
                        </span>
                      )}
                      {cell.winner && line.key in WIN_KEYS ? (
                        <span className={styles.win}>
                          <span aria-hidden="true">✓ </span>
                          {strings.win[line.key as keyof typeof WIN_KEYS]}
                        </span>
                      ) : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.priceNote}>{strings.note}</p>
      </div>
    </dialog>
  );
}
