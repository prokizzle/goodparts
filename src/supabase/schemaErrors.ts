/**
 * PostgREST error codes the readers need to distinguish, and nothing else.
 *
 * The client and the database are deployed from different repositories, so the
 * client can be ahead of the schema. When that happens PostgREST rejects the
 * whole select rather than returning the columns it could resolve, which turns a
 * missing join table into a total read failure.
 */

/**
 * True only while the app is ahead of the migration that adds entries.deleting_at (GOO-1040,
 * 20261009001000). The column is read so the entry screen can offer a kept delete again; a
 * database without it has no stamp to read.
 */
export function isMissingDeleteStampColumnError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === '42703' && typeof message === 'string' && message.includes('deleting_at');
}

/**
 * PostgREST's answer when a function is not in its schema cache, and Postgres' own
 * undefined_function for a request that gets past it. Either one means this bundle is
 * talking to a database that has not run the migration creating the function.
 *
 * Same allowlist as the web surface's `isMissingWithdrawalRpc`
 * (apps/goodparts-web/src/lib/oauth.ts), deliberately: the two surfaces ask the same
 * question of the same database and must not disagree about what "not deployed yet" looks
 * like.
 */
const MISSING_FUNCTION_CODES = new Set(['PGRST202', '42883']);

/**
 * True only while the app is ahead of the migration that creates an RPC.
 *
 * As narrow as the column guard above for the same reason: a permission denial (42501), an expired
 * JWT (PGRST301) or a raised `session_mismatch` must still surface. Only "there is no such
 * function" is a deployment-order fact the caller can reason about.
 */
export function isMissingRpcError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && MISSING_FUNCTION_CODES.has(code);
}
