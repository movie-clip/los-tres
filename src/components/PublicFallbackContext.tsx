'use client';

import { createContext, useContext } from 'react';

/**
 * Finished strings for the one public screen that renders on the client: the
 * error boundary (src/app/(public)/error.tsx), which cannot read configuration
 * or messages. PublicChrome fills it on the server.
 */
export type PublicFallbackValue = {
  heading: string;
  body: string;
  /** The way home: NotFound.backHome. */
  home: string;
  /** The finished home href, carrying the selected car (withCar('/', slug)); '/' with no car. */
  homeHref: string;
  /** "Reintentar": Error.retry. */
  retry: string;
  /** The retry label while the page draws again: Error.retrying. */
  retrying: string;
  /** The finished document title: Error.metaTitle with the site name. */
  title: string;
};

const PublicFallbackContext = createContext<PublicFallbackValue | null>(null);

export function PublicFallbackProvider({
  value,
  children,
}: {
  value: PublicFallbackValue;
  children: React.ReactNode;
}) {
  return <PublicFallbackContext.Provider value={value}>{children}</PublicFallbackContext.Provider>;
}

/** Null when no provider is above (the chrome itself failed). */
export function usePublicFallback(): PublicFallbackValue | null {
  return useContext(PublicFallbackContext);
}
