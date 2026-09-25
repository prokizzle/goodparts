# Decision: Read a prompt's question aloud, then record (opt-in)

Extends [023](023-spoken-insights.md) from insights to prompts (GOO-739). With the device-wide
"Read prompts aloud" setting on (off by default), a prompt's own screen shows **Listen** above
Record. Tapping it reads the question with the same on-device speech controller, and when the
reading ends it opens the recorder exactly as tapping Record does: the same `beginRecord`
call, so the take is attributed to the prompt's part or person and retires the prompt the
same way.

- **One controller.** Insights and prompts share the one native speech engine, and a
  recording start waits on its stop barrier, so a prompt reading is just another id
  (`prompt:<card key>`). The controller gained an `onDone` that fires only when the last
  chunk finishes, while the reading is still current, the app is in front, and no take is
  live or starting. A stop, a replacement, an error, a departure or empty text never opens
  the recorder.
- **No autoplay, no background playback.** 023's rule holds for prompts: nothing plays until
  Listen is tapped, it stops when the app leaves the foreground, and it never resumes. The
  "read the question when the app opens" trigger and screen-off playback in GOO-739's first
  draft were cut for this reason.
- **Record skips the reading.** Record stays enabled while Listen reads, and tapping it ends the
  reading first. A start that a gate refuses (paywall, consent, model not ready) never reaches the
  recorder's own stop, and the reading would otherwise end by asking again.
- **Android engine start.** Android queues an utterance spoken while its TTS engine is still
  starting, and `stop()` does not clear that queue. A reading stopped in that window would
  still play once the engine came up, into a take started by then.
  - On Android only, the controller waits for the engine's voice list before the first utterance.
    This covers insights too.
  - A stop ends that wait at once, so a recording start is never held behind it.
  - Listen starts the engine when it appears, so the first tap rarely waits.
  - If the engine hasn't started after 10 s, that tap reports an error, and the next tap tries
    again.
- **No metrics** (decision 018): no count of prompts heard.

Device smoke checks, as for 023:
- the speech-to-mic handoff, and that the answer's first words are in the take
- iOS silent mode, and Bluetooth routing
- VoiceOver and TalkBack reading over the question
- on Android, Listen then Record right after a cold launch

Related: [Guided prompts](../intent/feature-guided-prompts.md).

## Status

- **Created**: 2026-09-24 (Phase: Build)
- **Status**: Accepted
