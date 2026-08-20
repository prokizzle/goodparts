// Config guard for eas.json's submit profiles, following expoConfigContract.test.ts.
//
// eas-json defaults `releaseStatus` to `completed`, which on the Google Play production
// track means a 100% rollout the moment Play approves — no staged rollout, no halt. The
// profile therefore has to say otherwise explicitly, and nothing else in the suite would
// notice if someone deleted that line (GOO-495). `draft` rather than a staged
// `inProgress` rollout: Play does not allow a staged rollout for an app's first release
// on a track, and a draft means nothing goes live without a deliberate click in Play
// Console, where the rollout percentage (staged when available) is chosen.
import { readFileSync } from 'fs';
import { join } from 'path';

const eas = JSON.parse(readFileSync(join(__dirname, '../../eas.json'), 'utf8'));

describe('release-candidate build profiles ride the production update channel', () => {
  // The `internal` profile used to pin channel "internal" — a channel nothing ever
  // publishes to (the only OTA publisher targets `production`). The channel is baked
  // into the binary at prebuild, so vC12 shipped permanently unreachable by OTA
  // (GOO-488). Internal-track builds are release candidates built from the production
  // environment; they ride the production channel. Removing the key instead would be
  // worse: a build with no channel receives no updates at all.
  it('internal builds request production updates', () => {
    expect(eas.build?.internal?.channel).toBe('production');
    expect(eas.build?.internal?.environment).toBe('production');
  });

  it('production builds do too', () => {
    expect(eas.build?.production?.channel).toBe('production');
  });

  // development-tf is deliberately NOT pinned here: it is a dev-client build for
  // TestFlight dogfooding and rides the `development` channel on purpose — it is not a
  // release candidate, so stranding is not a concern for it.
});

describe('Android production submit contract', () => {
  const android = eas.submit?.production?.android ?? {};

  it('targets the production track with the Play service account', () => {
    expect(android.track).toBe('production');
    expect(android.serviceAccountKeyPath).toBe('./play-service-account.json');
  });

  it('creates a draft release rather than eas-json’s 100% default', () => {
    expect(android.releaseStatus).toBe('draft');
    // A rollout fraction only applies to `inProgress`; pairing it with `draft` is a
    // misconfiguration eas-json rejects.
    expect(android.rollout).toBeUndefined();
  });
});
