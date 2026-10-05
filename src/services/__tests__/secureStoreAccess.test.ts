import {
  SESSION_KEYCHAIN_ACCESSIBILITY,
  SECURE_GET_MAX_ATTEMPTS,
  classifySecureStoreFailure,
  isSecureStoreModuleMissing,
  recoverSecureGet,
  recoverSecureSet,
  secureGetRetryDelayMs,
  secureStoreFailureReport,
  parseRecordedChunkCount,
  recordedChunkCountAfterWrite,
  retrySecureStoreOperation,
  sessionChunkCountKey,
  sessionPresenceKey,
  shouldBlockAnonymousSignIn,
  resolveAnonymousSignInGate,
  shouldBlockAnonymousSignInWithBlobProbe,
  shouldReportSecureStoreFailureAsError,
  shouldRetrySecureGet,
  shouldRetrySecureSet,
} from '../secureStoreAccess';

describe('SESSION_KEYCHAIN_ACCESSIBILITY', () => {
  it('is AFTER_FIRST_UNLOCK so a locked device can still read the session', () => {
    // SecureStore's default is WHEN_UNLOCKED. That throws
    // "User interaction is not allowed" from the background (GOODPARTS-IOS-17)
    // and the adapter treated it as "keychain is gone" — falling back to
    // AsyncStorage or an empty session. AFTER_FIRST_UNLOCK is the class
    // expo-secure-store documents for "access the item when the phone is locked".
    // Not THIS_DEVICE_ONLY: an anonymous session IS the account and must
    // survive an encrypted backup restore.
    expect(SESSION_KEYCHAIN_ACCESSIBILITY).toBe('AFTER_FIRST_UNLOCK');
  });
});

describe('classifySecureStoreFailure', () => {
  it('recognises the production wrapping (GOODPARTS-IOS-17)', () => {
    const error = new Error(
      "FunctionCallException: Calling the 'getValueWithKeyAsync' function has failed " +
        '(at ExpoModulesCore/AsyncFunctionDefinition.swift:123)\n' +
        '→ Caused by: KeyChainException: User interaction is not allowed. ' +
        '(at ExpoSecureStore/SecureStoreModule.swift:168)',
    );
    expect(classifySecureStoreFailure(error)).toBe('interaction-denied');
  });

  it('recognises the native errSec name', () => {
    expect(classifySecureStoreFailure(new Error('errSecInteractionNotAllowed'))).toBe(
      'interaction-denied',
    );
  });

  it('walks Error.cause so a JS-wrapped native throw still matches', () => {
    const error = new Error('Calling the getValueWithKeyAsync function has failed');
    error.cause = new Error('User interaction is not allowed.');
    expect(classifySecureStoreFailure(error)).toBe('interaction-denied');
  });

  it('walks a plain-object throw with a message', () => {
    expect(
      classifySecureStoreFailure({ message: 'KeyChainException: User interaction is not allowed.' }),
    ).toBe('interaction-denied');
  });

  it('walks a string throw', () => {
    expect(classifySecureStoreFailure('User interaction is not allowed')).toBe('interaction-denied');
  });

  it('treats anything else as a real SecureStore outage', () => {
    expect(classifySecureStoreFailure(new Error('Keychain is unavailable'))).toBe('unavailable');
    expect(classifySecureStoreFailure({ code: 'ERR_SECURESTORE' })).toBe('unavailable');
    expect(classifySecureStoreFailure(null)).toBe('unavailable');
    expect(classifySecureStoreFailure(undefined)).toBe('unavailable');
    expect(classifySecureStoreFailure(42)).toBe('unavailable');
  });

  it('does not infinite-loop on a circular cause', () => {
    const error: { message: string; cause?: unknown } = { message: 'outer' };
    error.cause = error;
    expect(classifySecureStoreFailure(error)).toBe('unavailable');
  });
});

describe('recoverSecureGet', () => {
  it('returns the in-memory session when the keychain is only locked', () => {
    // Returning null here is how a background refresh becomes a second anonymous
    // user — getSession sees no session, ensureSupabaseAuth mints another.
    expect(recoverSecureGet('interaction-denied', true)).toBe('return-cached');
  });

  it('does not fall back to AsyncStorage just because the device is locked', () => {
    // After a successful migration the plaintext copy is gone. Falling back
    // would look like "no session" and, on set, would write the refresh token
    // back into unencrypted storage — the thing this adapter exists to stop.
    expect(recoverSecureGet('interaction-denied', false)).toBe('empty');
  });

  it('still falls back to AsyncStorage when SecureStore is actually unavailable — but only with no cache', () => {
    // The pre-migration plaintext copy is the one legitimate fallback target.
    // With a warm cache the cached session wins for every kind (GOO-490).
    expect(recoverSecureGet('unavailable', false)).toBe('fallback-async');
    expect(recoverSecureGet('unavailable', true)).toBe('return-cached');
  });
});

describe('recoverSecureSet', () => {
  it('keeps the value in memory when the keychain refuses interaction', () => {
    expect(recoverSecureSet('interaction-denied')).toBe('keep-memory');
  });

  it('falls back to AsyncStorage only for a real outage', () => {
    expect(recoverSecureSet('unavailable')).toBe('fallback-async');
  });
});

describe('shouldReportSecureStoreFailureAsError', () => {
  it('does not page on a locked-device read', () => {
    expect(shouldReportSecureStoreFailureAsError('interaction-denied')).toBe(false);
  });

  it('still reports a genuine SecureStore outage', () => {
    expect(shouldReportSecureStoreFailureAsError('unavailable')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// GOO-490 — the Android half of GOODPARTS-IOS-17.
// ---------------------------------------------------------------------------

describe('classifySecureStoreFailure — Android Keystore (GOO-490)', () => {
  // Android Keystore reads fail transiently (daemon hiccup, device mid-unlock, OEM
  // bugs) with messages the iOS-flavoured matcher never saw, so every one of them was
  // classified 'unavailable' → AsyncStorage fallback → empty after the GOO-356
  // migration → a fresh anonymous user and an orphaned journal. The Play robo crawl
  // showed exactly that: a second anonymous signup 73 s after the first, no logout.
  it('recognises Keystore failure signatures as keystore-error', () => {
    for (const message of [
      'Could not decrypt the value for SecureStore',
      'Could not encrypt the value for SecureStore',
      'android.security.KeyStoreException: Key user not authenticated',
      'User not authenticated',
      'javax.crypto.BadPaddingException: error while decrypting',
      'GeneralSecurityException thrown by Keystore',
    ]) {
      expect(classifySecureStoreFailure(new Error(message))).toBe('keystore-error');
    }
  });

  it('walks Error.cause for wrapped Keystore throws', () => {
    expect(
      classifySecureStoreFailure(new Error('read failed', { cause: new Error('Keystore is locked') })),
    ).toBe('keystore-error');
  });

  it('leaves the iOS classifications untouched', () => {
    expect(classifySecureStoreFailure(new Error('User interaction is not allowed'))).toBe('interaction-denied');
    expect(classifySecureStoreFailure(new Error('module missing'))).toBe('unavailable');
  });
});

describe('recoverSecureGet — cache first for every failure kind (GOO-490)', () => {
  // Previously 'unavailable' ignored a warm in-memory session and fell back to
  // AsyncStorage — dropping a session this process was actively using because one
  // read threw. Whatever the failure, the cache is the session we already proved.
  it('returns the cached session for every kind when one exists', () => {
    expect(recoverSecureGet('interaction-denied', true)).toBe('return-cached');
    expect(recoverSecureGet('keystore-error', true)).toBe('return-cached');
    expect(recoverSecureGet('unavailable', true)).toBe('return-cached');
  });

  it('reads the AsyncStorage fallback on a Keystore error with no cache', () => {
    // An unmigrated install's only session still lives in AsyncStorage; answering
    // 'empty' there would orphan it. Post-migration the store is empty, so this
    // costs nothing for migrated installs — and the SET side still never writes
    // the refresh token back to plaintext (recoverSecureSet keeps memory).
    expect(recoverSecureGet('keystore-error', false)).toBe('fallback-async');
  });
});

describe('recoverSecureSet — keystore errors keep the in-memory value', () => {
  it('does not write the refresh token to plaintext on a Keystore hiccup', () => {
    expect(recoverSecureSet('keystore-error')).toBe('keep-memory');
  });
});

describe('secure get retry policy (GOO-490)', () => {
  it('retries Keystore errors a bounded number of times', () => {
    expect(SECURE_GET_MAX_ATTEMPTS).toBe(3);
    expect(shouldRetrySecureGet('keystore-error', 1)).toBe(true);
    expect(shouldRetrySecureGet('keystore-error', 2)).toBe(true);
    expect(shouldRetrySecureGet('keystore-error', SECURE_GET_MAX_ATTEMPTS)).toBe(false);
  });

  it('does not retry kinds that cannot clear in milliseconds', () => {
    // A locked device stays locked; a missing module stays missing.
    expect(shouldRetrySecureGet('interaction-denied', 1)).toBe(false);
    expect(shouldRetrySecureGet('unavailable', 1)).toBe(false);
  });

  it('backs off between attempts and stays sub-second', () => {
    expect(secureGetRetryDelayMs(1)).toBe(150);
    expect(secureGetRetryDelayMs(2)).toBe(300);
    expect(secureGetRetryDelayMs(2)).toBeLessThan(1000);
  });
});

describe('retrySecureStoreOperation', () => {
  it('retries a transient Keystore failure with the shared backoff, then returns the operation result', async () => {
    const operation = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new Error('Keystore is locked'))
      .mockResolvedValueOnce('session');
    const onRetry = jest.fn();
    const wait = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);

    await expect(
      retrySecureStoreOperation(operation, {
        shouldRetry: shouldRetrySecureGet,
        onRetry,
        wait,
      }),
    ).resolves.toBe('session');

    expect(operation).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledWith(1);
    expect(wait).toHaveBeenCalledWith(150);
  });

  it('propagates a non-retryable failure without announcing or waiting', async () => {
    const error = new Error('User interaction is not allowed');
    const onRetry = jest.fn();
    const wait = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);

    await expect(
      retrySecureStoreOperation(() => Promise.reject(error), {
        shouldRetry: shouldRetrySecureGet,
        onRetry,
        wait,
      }),
    ).rejects.toBe(error);

    expect(onRetry).not.toHaveBeenCalled();
    expect(wait).not.toHaveBeenCalled();
  });
});

describe('secureStoreFailureReport (GOO-490)', () => {
  // The ticket's observability half: Keystore failures must reach Sentry with a
  // reason, but as warnings — they are device weather, not an outage.
  it('pages only for a genuine SecureStore outage', () => {
    expect(secureStoreFailureReport('unavailable')).toEqual({ level: 'error', reason: 'securestore-failed' });
  });

  it('reports locked-keychain and Keystore failures as warnings with reasons', () => {
    expect(secureStoreFailureReport('interaction-denied')).toEqual({ level: 'warning', reason: 'keychain-locked' });
    expect(secureStoreFailureReport('keystore-error')).toEqual({ level: 'warning', reason: 'keystore-error' });
  });

  it('agrees with the legacy error predicate', () => {
    expect(shouldReportSecureStoreFailureAsError('unavailable')).toBe(true);
    expect(shouldReportSecureStoreFailureAsError('keystore-error')).toBe(false);
  });
});

describe('anonymous sign-in guard (GOO-490)', () => {
  // The last line of defence: when a session was persisted on this install but
  // storage answered "nothing", minting a fresh anonymous user orphans the journal.
  // The presence marker is a non-secret AsyncStorage flag the adapter maintains
  // alongside the secure write, so it survives a Keystore hiccup by construction.
  it('derives a stable non-secret marker key', () => {
    expect(sessionPresenceKey('sb-abc-auth-token')).toBe('goodparts.sessionPresent.sb-abc-auth-token');
  });

  it('derives a stable non-secret chunk-count key beside it', () => {
    // Beside the marker, and non-secret for the same reason: it holds a small integer,
    // never a token. Removal reads it when the keychain's own count cannot be decrypted
    // (GOO-535), which is the only way to know how many chunks to delete.
    expect(sessionChunkCountKey('sb-abc-auth-token')).toBe(
      'goodparts.sessionChunkCount.sb-abc-auth-token',
    );
    expect(sessionChunkCountKey('sb-abc-auth-token')).not.toBe(
      sessionPresenceKey('sb-abc-auth-token'),
    );
  });

  it('reads the recorded chunk count, or null for anything it did not write', () => {
    expect(parseRecordedChunkCount('3')).toBe(3);
    expect(parseRecordedChunkCount(null)).toBeNull();
    expect(parseRecordedChunkCount('')).toBeNull();
    expect(parseRecordedChunkCount('0')).toBeNull(); // zero chunks is not a session
    expect(parseRecordedChunkCount('2.5')).toBeNull();
    expect(parseRecordedChunkCount('-1')).toBeNull();
    expect(parseRecordedChunkCount('lots')).toBeNull();
  });

  it('records a high-water mark, so a shrink never lowers what removal sweeps', () => {
    // An over-count costs a no-op delete; an under-count strands a fragment of a
    // previous session in the keychain, which is the thing this record exists to stop.
    expect(recordedChunkCountAfterWrite(null, 2)).toBe(2);
    expect(recordedChunkCountAfterWrite(2, 3)).toBe(3);
    expect(recordedChunkCountAfterWrite(3, 2)).toBe(3);
  });

  it('blocks the anonymous signup while the marker says a session exists', () => {
    expect(shouldBlockAnonymousSignIn(true)).toBe(true);
  });

  it('lets a genuinely fresh install sign up', () => {
    expect(shouldBlockAnonymousSignIn(false)).toBe(false);
  });

  it('does not block when the marker outlived a removed session blob', () => {
    expect(shouldBlockAnonymousSignInWithBlobProbe('absent')).toBe(false);
  });

  it('still blocks while the blob exists but is unreadable', () => {
    expect(shouldBlockAnonymousSignInWithBlobProbe('present')).toBe(true);
    expect(shouldBlockAnonymousSignInWithBlobProbe('unreadable')).toBe(true);
  });

  it('lets sign-up proceed when neither marker nor blob exists', () => {
    expect(shouldBlockAnonymousSignInWithBlobProbe('absent')).toBe(false);
  });

  it('blocks when a blob exists even if the marker write failed', () => {
    expect(shouldBlockAnonymousSignInWithBlobProbe('present')).toBe(true);
    expect(shouldBlockAnonymousSignInWithBlobProbe('unreadable')).toBe(true);
  });
});

describe('resolveAnonymousSignInGate (#345 orchestration)', () => {
  // #345: a secure write can outlive a failed marker write. Probing only when
  // marker=true skipped that case and minted a second anonymous user. The fix is
  // always probe; this function encodes what ensureSupabaseAuth does with the result.
  it('blocks when the blob exists but the marker is unset (failed marker write)', () => {
    expect(resolveAnonymousSignInGate(false, 'present')).toBe('block');
  });

  it('blocks when the blob cannot be ruled out after a transient outage', () => {
    expect(resolveAnonymousSignInGate(false, 'unreadable')).toBe('block');
    expect(resolveAnonymousSignInGate(true, 'unreadable')).toBe('block');
  });

  it('clears a stale marker only after the probe confirms the blob is gone', () => {
    expect(resolveAnonymousSignInGate(true, 'absent')).toBe('clear-marker-then-mint');
  });

  it('mints on a genuinely fresh install (no marker, no blob)', () => {
    expect(resolveAnonymousSignInGate(false, 'absent')).toBe('mint');
  });

  it('does not clear the marker when the blob still exists', () => {
    expect(resolveAnonymousSignInGate(true, 'present')).toBe('block');
  });
});

describe('shouldRetrySecureSet', () => {
  it('mirrors the read retry policy for Keystore errors', () => {
    expect(shouldRetrySecureSet('keystore-error', 1)).toBe(true);
    expect(shouldRetrySecureSet('keystore-error', SECURE_GET_MAX_ATTEMPTS)).toBe(false);
    expect(shouldRetrySecureSet('interaction-denied', 1)).toBe(false);
  });
});

describe('isSecureStoreModuleMissing', () => {
  it('recognises a missing native module', () => {
    expect(isSecureStoreModuleMissing(new Error('module missing'))).toBe(true);
    expect(isSecureStoreModuleMissing(new Error('Cannot find native module ExpoSecureStore'))).toBe(true);
    expect(isSecureStoreModuleMissing(new Error('expo.modules.securestore not linked'))).toBe(true);
  });

  it("recognises the New Architecture TurboModuleRegistry missing-module signature", () => {
    expect(
      isSecureStoreModuleMissing(
        new Error(
          "TurboModuleRegistry.getEnforcing(...): 'ExpoSecureStore' could not be found. Verify that a module by this name is registered in the native binary.",
        ),
      ),
    ).toBe(true);
  });

  it('does not treat transient keychain outages as module missing', () => {
    expect(isSecureStoreModuleMissing(new Error('Keychain is unavailable'))).toBe(false);
    expect(isSecureStoreModuleMissing({ code: 'ERR_SECURESTORE' })).toBe(false);
    expect(isSecureStoreModuleMissing(new Error('User interaction is not allowed'))).toBe(false);
  });
});
