/**
 * Validation shared by the admin user APIs.
 */

/** bcrypt only uses the first 72 bytes of a password. */
const MAX_PASSWORD_BYTES = 72;

export const MIN_PASSWORD_LENGTH = 8;

/** Returns an error message, or null if the password is acceptable. */
export function checkPassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length === 0) {
    return "Password is required.";
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must contain at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    return "Password is too long (maximum 72 characters).";
  }

  if (password.trim() !== password) {
    return "Password must not start or end with a space.";
  }

  return null;
}

/** Lower-cased, trimmed email, or null if it does not look like one. */
export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const email = value.trim().toLowerCase();

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return null;
  }

  return email;
}

/** Trimmed display name, or null if empty or too long. */
export function normaliseName(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const name = value.trim();

  if (!name || name.length > 100) {
    return null;
  }

  return name;
}
