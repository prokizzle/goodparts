/**
 * auth.ts is outside the coverage gate. These pin, from its source, that merge claims are stored
 * only through the durable claim store (GOO-582): no claim key is written through the session
 * adapter, which swallows failed writes, and the single-slot keys are gone from it (GOO-579).
 */
import { readFileSync } from 'fs';
import path from 'path';

const AUTH = path.join(__dirname, '..', 'supabase', 'auth.ts');
const source = readFileSync(AUTH, 'utf8');

describe('merge-claim storage in auth.ts', () => {
  it('never writes through the session adapter', () => {
    expect(source).not.toMatch(/secureSessionStorage/);
    expect(source).not.toMatch(/(?:import\s+\*\s+as\s+SecureStore|SecureStore\.(?:setItemAsync|getItemAsync|deleteItemAsync))/);
    expect(source).not.toMatch(/(?:import\s+AsyncStorage|AsyncStorage\.(?:setItem|getItem|removeItem))/);
  });

  it('names no single-claim key', () => {
    expect(source).not.toMatch(/goodparts\.pendingMergeClaim(Destination|Source|Origin)?['.]/);
    expect(source).not.toMatch(/MERGE_CLAIM_(KEY|DESTINATION_KEY|SOURCE_KEY|ORIGIN_KEY)/);
  });

  it('stores claims through the pending claim store', () => {
    expect(source).toMatch(/createPendingClaimStore\(/);
    expect(source).toMatch(/createClaimSecureStore\(/);
  });
});
