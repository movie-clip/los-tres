import type { ReactNode } from 'react';

export type GoLinkProps = {
  /** Relative path /go/<id>, from goPath() in the page. Never a shop URL. */
  href: string;
  /** The link's accessible name, "Ir a {shopName}"; it holds the visible words (Q-12). */
  accessibleName: string;
  /** The visible words, the same string as the accessible name today; both are kept for #580. */
  label: ReactNode;
  className?: string;
  /** A class for the visible words, so a size or a width can hide them visually. */
  labelClassName?: string;
  testId: string;
};

/**
 * The one /go anchor of the shop line and the best-price bar (S19.13). A plain anchor: never the client-routing
 * link of Next (it prefetches), never a target, and no noreferrer, so the redirect reads the source page from the Referer.
 * The arrow is a decorative text mark, hidden from assistive technology. A no-break space ends the label, so the arrow
 * never wraps alone (S19.8 D-35); it sits inside the label's span, so a width that hides both spans hides it too.
 */
export function GoLink({ href, accessibleName, label, className, labelClassName, testId }: GoLinkProps) {
  return (
    <a href={href} rel="sponsored nofollow" aria-label={accessibleName} className={className} data-testid={testId}>
      <span className={labelClassName}>
        {label}
        {'\u00a0'}
      </span>
      <span aria-hidden="true">↗</span>
    </a>
  );
}
