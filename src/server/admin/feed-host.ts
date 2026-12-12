import 'server-only';

/**
 * The only way a feed address, opened by its reader (US-10.3), becomes display text (guardrail 5, S3.1):
 * its host name alone, or null when it cannot be read as an address with a host
 * (the `demo-feed:` values, a file name, a sealed stand-in, anything else). The host excludes the
 * scheme, user name, password, port, path, query and fragment, and the URL
 * parser has lower-cased it. Never returns, logs or throws the input.
 */
export function feedHost(stored: string): string | null {
  let url: URL;
  try {
    url = new URL(stored);
  } catch {
    return null;
  }
  return url.hostname !== '' ? url.hostname : null;
}
