// Admin authentication constants. No `server-only` marker and no imports: the
// sign-in page passes the lifetime to its Spanish copy, and the CLI shares the
// password limits.

/** An admin session ends this many hours after sign-in: absolute, no idle timeout, no extension (D-9). */
export const SESSION_LIFETIME_HOURS = 8;

/** The session lifetime in seconds, as Better Auth's `session.expiresIn` takes it. */
export const SESSION_LIFETIME_SECONDS = SESSION_LIFETIME_HOURS * 60 * 60;

/**
 * The shortest password `create-admin` accepts; there is no composition rule (US-2.2). Sign-in applies
 * no minimum, so a shorter password made before this rule works until it is replaced.
 */
export const PASSWORD_MIN_LENGTH = 12;

/** The longest password `create-admin` accepts. Sign-in refuses a longer one as a wrong password and never hashes it. */
export const PASSWORD_MAX_LENGTH = 128;

/** The only value ever stored in `admin_users.name`: no personal data. */
export const ADMIN_NAME = 'admin';

/** The session cookie name prefix: the cookie is `admin.session_token`. */
export const COOKIE_PREFIX = 'admin';
