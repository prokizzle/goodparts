import { base64ToBytes } from '../services/wav';

/**
 * The access-token claims the session bind reads (GOO-855). Decoded locally, never verified: these
 * only steer client-side decisions (whether to try a bind, which session a refresh would touch),
 * and the server verifies the token on every request that matters.
 *
 *   sessionId    `session_id`, the auth.sessions row the token belongs to. Session has no field
 *                for it, and it is what the bind is keyed on.
 *   isAnonymous  `is_anonymous === true`.
 *   app          `app`, stamped by the access-token hook once the session is bound. The hook never
 *                writes app:null, so a missing claim means unbound.
 */
export interface AccessTokenClaims {
  sessionId: string | null;
  isAnonymous: boolean;
  app: string | null;
}

/** The claims, or null when the token is not a three-part JWT with a JSON object payload. */
export function accessTokenClaims(accessToken: string): AccessTokenClaims | null {
  const segments = accessToken.split('.');
  if (segments.length !== 3) return null;
  let payload: unknown;
  try {
    // base64url to base64; base64ToBytes ignores the missing padding. Not atob: Hermes lacks a
    // dependable one.
    const base64 = segments[1].replace(/-/g, '+').replace(/_/g, '/');
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(base64ToBytes(base64)));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const claims = payload as Record<string, unknown>;
  const sessionId = claims.session_id;
  return {
    sessionId: typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : null,
    isAnonymous: claims.is_anonymous === true,
    app: typeof claims.app === 'string' ? claims.app : null,
  };
}
