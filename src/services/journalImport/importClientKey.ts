// The idempotency key for one confirmed import (decision 017): minted when the person confirms,
// reused for every retry of that import under the same account, never across accounts. The server
// accepts 1 to 200 characters; a replay with a key that already landed returns the same batch.

const RANDOM_PARTS = 3;

export function mintImportClientKey(nowMs: number, random: () => number = Math.random): string {
  const noise = Array.from({ length: RANDOM_PARTS }, () => Math.floor(random() * 36 ** 6).toString(36)).join('');
  return `import:${nowMs.toString(36)}:${noise}`;
}
