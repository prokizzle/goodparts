/** Returns true when the error is Firebase Auth's "already-initialized" error. */
export function isAuthAlreadyInitialized(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'auth/already-initialized'
  );
}
