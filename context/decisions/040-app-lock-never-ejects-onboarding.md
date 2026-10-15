# 040 — App lock reports what it did, and never ejects anyone from onboarding

**Status:** accepted (GOO-1108), 2026-10-14.
**Related:** 039 (onboarding consent cards and step events), GOO-738 (a take behind the lock)

## Context

Nick's TestFlight run of the GOO-1102 onboarding (iOS, fresh install, Face ID already allowed):
App lock on the permissions step answered "Couldn't turn this on" twice, then the lock screen came
up, and unlocking landed on the journal with onboarding unfinished. PostHog has
`onboarding_permission_result {app_lock, failed}` twice, then nothing from onboarding: no
`onboarding_exited`, no step event, and a `resume` six minutes later in the same process.

Three causes, traced in code. The simulator repro was cut short by memory pressure.

1. **The enable failed after it had worked.** `enableAppLockWithBiometrics` writes
   `goodparts:applock` and then republishes the curiosity widget
   (`updateCuriosityWidgetAppLock` → `publishSnapshot(privacyCritical = true)`), which rethrows.
   The lock screen appearing later shows the write had landed, so the throw came from the widget.
   Every path swallowed the error, so Sentry has nothing. Why the widget publish throws was
   unverified here. GOO-1110 settled it once Sentry caught it (GOODPARTS-IOS-1Z): the snapshot's
   `targetUrl: null` arrives in native code as `NSNull`, and `NSNull` is not a property-list value,
   so expo-widgets' UserDefaults write of the timeline raises. Every publish failed, not only the
   privacy-critical ones. The guess first written here, a `NullCastException`, was wrong:
   `getAny()` turns null into `NSNull` without throwing.
2. **The lock locked behind its own prompt.** AppLockGate locks on any state but `active` once the
   preference is on. On iOS the Face ID prompt reports `inactive`, so the second tap's prompt
   locked the app.
3. **Locking unmounts the app, and the remount skipped onboarding.** The gate renders the lock
   screen in place of its children, and GOO-738's take adoption depends on that. The root Stack's
   state goes with it, and on the remount after unlock the StackRouter starts on its first route
   name. expo-router lists the screens a layout names first, so that was `(tabs)`, not `index`, and
   the onboarding check never ran. The step lived in component state, so it was lost either way.

## Decision

- **The preference is the lock.** `setAppLockEnabled` resolves once it is written, and a widget
  republish failure goes to Sentry (`flow: appLock`, `step: widget`, the whole error) without
  failing the call. The row says granted when the lock is on. `enableAppLockWithBiometrics`
  reports its own `error` to Sentry once (`step: enable`); a declined prompt sends nothing. The
  widget snapshot keeps its shape until Sentry shows the real error.
- **No lock behind the app's own permission prompt, and no way around the lock through it.** The
  prompt counter moved from onboardingMetrics into `permissionPromptState`, and it wraps only the
  system dialog call: the microphone and notification requests and `authenticateAsync`, never
  the reminder scheduling, preference write or widget publish after them. A dialog counts as open
  for 60 seconds at most (`PROMPT_SKIP_DEADLINE_MS`), so a request that never settles cannot hold
  the lock off. A leave while a dialog is open is remembered (`pendingLockRef`). On the next
  `active` the app locks if it was away more than 30 seconds, if the preference cannot be read, or,
  on iOS, if a real `background` came (Home during an alert). iOS reports its own dialogs as
  `inactive` only, so a `background` there is the person leaving. Android reports its own dialog as
  `background`, and locking on it would unmount the screen that asked, so there only time away
  counts.
- **The gate follows the preference as it is written.** `appLockPreferences` publishes every write
  (`onAppLockChange`), and AppLockGate sets its flag at once, so the first Home after turning the
  lock on locks, and turning it off stops locking. It used to read the preference only at mount and
  on `active`: Android's biometric prompt need not pause the activity, and on iOS the `active` read
  could land before the write. A read that started before a write does not put back the value it
  read.
- **Onboarding resumes.** `onboardingProgress` keeps the step, stored by its key so an update that
  adds or reorders steps never resumes at another one (an unknown key starts at Welcome), and both
  answers in AsyncStorage on the device, read before the first step shows and saved on each move. It is cleared once
  completion is recorded and when the account is deleted. The first-part answer never leaves the
  device and never reaches analytics. Step events wait for the read, so a resumed onboarding does
  not report a Welcome view.
- **The root Stack starts at `index`.** It is the first `Stack.Screen`, so the remount runs the
  onboarding check (`rootStackInitialRouteContract.test.ts`). It is not set as
  `unstable_settings.initialRouteName`, which would put `index` under every deep-linked screen.
  The launch splash is held once per process (`takeLaunchSplashMs`), so an unlock does not replay
  it.

## Consequences

- Unlocking mid-onboarding returns to the step that was showing, answers kept.
- An onboarded person who unlocks lands on the journal, as before, after the index check.
- A widget that could not be told the lock is on may still show its last question. That case now
  reaches Sentry, where it used to look like a failed enable with the lock on.
- OTA-safe: no native, package or lockfile change, and the fingerprint is unchanged.
- Known gap, left as it was: a cold start that cannot read the preference stays unlocked. Failing
  closed there could trap someone whose device has no biometrics enrolled.

## Alternatives considered

- **Overlay the lock instead of unmounting.** Rejected: GOO-738's take adoption depends on
  RecordingProvider being unmounted for the whole lock.
- **Don't lock during onboarding.** Rejected: a lock that is on stays on.
- **Drop the snapshot's nulls now.** Deferred until the Sentry report; GOO-1110 did it.
