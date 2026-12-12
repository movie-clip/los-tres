'use client';

import { AdminHeader } from '@/components/admin/AdminHeader';
import { useAdminFallback } from '@/components/admin/AdminFallbackContext';
import { AdminMessage } from '@/components/admin/AdminMessage';

/**
 * Any failure rendering an admin page is answered with the Unavailable screen:
 * the brand-only header, a heading and a text, with no link. A production error
 * boundary cannot tell AdminUnavailableError from another error, and nothing
 * from the admin area is shown either way. The address is kept, so reloading the
 * page runs the check again.
 */
export default function AdminError() {
  const fallback = useAdminFallback();
  if (!fallback) return null;
  return (
    <>
      <AdminHeader siteName={fallback.siteName} areaLabel={fallback.areaLabel} />
      <AdminMessage heading={fallback.heading} body={fallback.body} />
    </>
  );
}
