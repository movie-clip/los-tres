'use client';

import { useEffect } from 'react';

/**
 * Closes the search bar when its page is left (S20.3, D-41). A browser may keep a left page whole and show that same
 * page on Back; without this it would come back with the bar open over it. It closes the bar in the form it is open
 * in, modal or popover, and leaves the typed text alone. Draws nothing: without script the bar works the same, only
 * such a Back may show it open.
 */
export function SearchBarCloseOnLeave({ barId }: { barId: string }) {
  useEffect(() => {
    const closeBar = () => {
      const bar = document.getElementById(barId) as HTMLDialogElement | null;
      if (bar === null) return;
      if (bar.open) bar.close();
      // A browser without popover support throws on the selector, and has no popover to close.
      else if (typeof bar.hidePopover === 'function' && bar.matches(':popover-open')) bar.hidePopover();
    };
    window.addEventListener('pagehide', closeBar);
    return () => window.removeEventListener('pagehide', closeBar);
  }, [barId]);

  return null;
}
