# Decision: Opt-in device speech for insights

Use Expo Speech for an explicit Play/Stop control on the brief and detail. A pure
selector reuses the detail paragraphs and citation parser, strips formatting and
legacy prompt ordinals, and splits the result to fit the native input limit.

One process-wide speech controller serializes native stop/start calls. Cancellation
invalidates pending starts and late callbacks. Backgrounding, navigation, account
changes, and unmount stop playback; microphone startup awaits the same stop barrier.
The controller checks recorder state again after asynchronous preparation.

On iOS, `useApplicationAudioSession: false` lets the system own the speech session;
playback never changes the application audio category. Recording retains its existing
explicit audio-mode setup. Android uses the configured system TTS engine. No text is
sent to an application-managed speech service. No autoplay or background playback.

The new native dependency needs a store/development build. Do not publish this change
as an OTA for an older runtime. Physical-device voice availability, silent-mode behavior,
and microphone handoff remain release smoke checks.

Reference: [Expo SDK 57 Speech](https://docs.expo.dev/versions/v57.0.0/sdk/speech/).
Related: [Insights](../intent/feature-insights.md).

## Status

- **Created**: 2026-09-20 (Phase: Intent)
- **Status**: Accepted
