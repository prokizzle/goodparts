/**
 * PostgREST error codes the readers need to distinguish, and nothing else.
 *
 * The client and the database are deployed from different repositories, so the
 * client can be ahead of the schema. When that happens PostgREST rejects the
 * whole select rather than returning the columns it could resolve, which turns a
 * missing join table into a total read failure.
 */

/**
 * "Could not find a relationship between '<table>' and '<embed>' in the schema
 * cache" — returned with HTTP 400 when a select embeds a relation PostgREST
 * cannot resolve, including when the embedded table does not exist at all.
 */
export const PGRST_MISSING_RELATIONSHIP = 'PGRST200';

/**
 * True only for the missing-embed case, so a reader can retry without the embed.
 *
 * Deliberately narrow: falling back on any error would mask real failures. An
 * RLS denial (42501) or an expired JWT (PGRST301) must still surface, because
 * silently returning partial data in a journal is worse than an error state.
 */
export function isMissingEmbedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === PGRST_MISSING_RELATIONSHIP;
}

/** True only while the app is ahead of the migration that adds detail_body. */
export function isMissingInsightDetailColumnError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === '42703' && typeof message === 'string' && message.includes('detail_body');
}
