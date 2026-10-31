/**
 * The legal-notice address check (GOO-914), pure so the screen can hold its Save button without
 * loading supabase-js. It is the server's own test (the notice_contacts CHECK in migration
 * 20261030000400), so a typo fails here first rather than as a refusal.
 */
const NOTICE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MIN_EMAIL_LENGTH = 3;
const MAX_EMAIL_LENGTH = 254;

/** The address as the server stores it: trimmed and lower-cased. Null when it cannot be one. */
export function normalizeNoticeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length < MIN_EMAIL_LENGTH || email.length > MAX_EMAIL_LENGTH) return null;
  return NOTICE_EMAIL.test(email) ? email : null;
}
