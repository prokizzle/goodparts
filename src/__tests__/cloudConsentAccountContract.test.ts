import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import { join } from 'path';
import { CLOUD_CONSENT_VERSION } from '../services/transcriptionPreferenceState';

/**
 * Cloud consent is bound to an account (GOO-654), asserted against the wiring's source.
 *
 * The rules are pure and pinned in transcriptionPreferenceState.test.ts, and the drain is driven
 * through a harness in recordingConsentWait.test.ts. What neither reaches is RecordingProvider,
 * which no test renders: it is where the record-time prompt reads the grant, where Accept writes
 * it, and where a device-wide grant is bound to the first account signed in. A provider that read
 * or wrote consent without the account would type-check (`uid` is nullable) and pass every test,
 * and it would hand one account's consent to the next account on the device.
 */

const read = (relative: string) => readFileSync(join(__dirname, '..', relative), 'utf8');
const provider = read('components/recording/RecordingProvider.tsx');

describe('RecordingProvider cloud consent wiring', () => {
  it('prompts on the signed-in account\'s own grant', () => {
    expect(provider).toMatch(
      /consentGrantedAt: cloudConsentGrantedAtFor\(\s*cachedTranscriptionPreference\(\),\s*useJournalStore\.getState\(\)\.uid,\s*\)/,
    );
  });

  it('records an accepted prompt for the signed-in account', () => {
    expect(provider).toContain(
      "void saveCloudConsent(useJournalStore.getState().uid, Date.now(), 'app_record_prompt');",
    );
  });

  it('binds an unbound grant to the account on every uid change, before the session resume', () => {
    const effect = provider.slice(provider.indexOf('if (!uid) return;'), provider.indexOf('}, [uid]);'));
    const bind = effect.indexOf('void bindUnboundCloudConsent(uid);');
    expect(bind).toBeGreaterThan(-1);
    expect(effect.indexOf('void resumeTranscriptionForSession();')).toBeGreaterThan(bind);
  });

  // GOO-893: the ledger restore runs for the account just signed in, after the bind, so a grant
  // the bind gave this account is the one reconciled and sent.
  it('syncs the account\'s grant with the server consent ledger on every uid change, after the bind', () => {
    const effect = provider.slice(provider.indexOf('if (!uid) return;'), provider.indexOf('}, [uid]);'));
    expect(effect.indexOf('void syncConsentLedger(uid);')).toBeGreaterThan(
      effect.indexOf('void bindUnboundCloudConsent(uid);'),
    );
  });
});

describe('cloud disclosure version', () => {
  it('requires a version change when disclosure copy changes', () => {
    // Update this approved hash/version pair together when CLOUD_DISCLOSURE changes.
    // A shipped wording needs a new version: 2026-10-07 names AWS as the worker host where
    // 2026-10-01 named Google Cloud, so 2026-10-01 grants stop counting (GOO-996, decision 003).
    // 2026-10-07 never shipped, so its tightened clause (one AWS region for worker and Bedrock)
    // keeps the version and replaces the hash.
    const approved = {
      '4dfb8d8674a66b19a6aff4e7fd8da7a467eb4b8c0e01bea519244a1aecf57d8e': '2026-10-07',
    };
    const disclosureSource = readFileSync(join(__dirname, '..', 'services/cloudDisclosure.ts'));
    const hash = createHash('sha256').update(disclosureSource).digest('hex');
    expect(approved[hash as keyof typeof approved]).toBe(CLOUD_CONSENT_VERSION);
  });
});

describe('the drain asks about the take, not the session', () => {
  it('checks consent for the queued job itself', () => {
    expect(read('services/transcriptionDrain/gates.ts')).toMatch(/await hasCloudConsentForTake\(job,/);
  });

  // The consent read awaits AsyncStorage, so the session can rotate before it resolves
  // (GOO-654 review). The ownership check at the head of the iteration is stale by then, so
  // the drain must re-check it — via the same guard every other post-await submit path uses —
  // before acting on the consent result.
  it('re-checks job ownership against the current session right after that await', () => {
    const source = read('services/transcriptionDrain/gates.ts');
    const start = source.indexOf('await hasCloudConsentForTake(job,');
    expect(start).toBeGreaterThan(-1);
    const after = source.slice(start, start + 700);
    // drainStepForOwnership delegates to guardOwnershipBeforeSubmit for every post-await path.
    expect(after).toMatch(/guardOwnershipBeforeSubmit\(job\)|drainStepForOwnership\(job\)/);
  });
});
