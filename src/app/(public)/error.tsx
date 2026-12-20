'use client';

import { useTransition } from 'react';

import { EmptyDrawing } from '@/components/EmptyDrawing';
import { ErrorRetry } from '@/components/ErrorRetry';
import { usePublicFallback } from '@/components/PublicFallbackContext';

import styles from './error.module.css';

/**
 * Any failure rendering a public page is answered here: Spanish copy, a way to try
 * again and a way home, inside the public header and footer the layout already draws.
 * It never renders `error.message` or `digest`: a failed search must not echo the term
 * (a query error carries it) and no server detail reaches a visitor. Of the props Next
 * passes it reads `retry` only (S20.8 D-A): it refetches the page and redraws, where
 * the boundary's other reset would redraw the payload that already failed.
 *
 * A client boundary cannot call next-intl without a provider, so the finished
 * strings come from the context PublicChrome fills on the server (the admin
 * error page works the same way). The way home is a plain anchor with the finished
 * href (it carries the selected car): a failed render must not depend on the router.
 * The document title is a title element, which React hoists into the head.
 */
export default function PublicError({ retry }: { retry: () => void }) {
  const fallback = usePublicFallback();
  const [pending, startTransition] = useTransition();
  if (!fallback) return null;
  return (
    <>
      <title>{fallback.title}</title>
      <main className={`page ${styles.page}`} data-testid="public-error">
        <EmptyDrawing kind="error" size="hero" />
        <h1 className={styles.heading}>{fallback.heading}</h1>
        <p className={styles.body}>{fallback.body}</p>
        <div className={styles.actions}>
          <ErrorRetry
            label={fallback.retry}
            pendingLabel={fallback.retrying}
            pending={pending}
            onRetry={() => startTransition(() => retry())}
          />
          <a href={fallback.homeHref} className={styles.home}>
            {fallback.home}
          </a>
        </div>
      </main>
    </>
  );
}
