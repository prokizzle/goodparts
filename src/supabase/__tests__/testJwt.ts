/** An unsigned, JWT-shaped access token carrying `payload`, for tests that only decode claims. */
export function fakeAccessToken(payload: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(payload)}.signature`;
}
