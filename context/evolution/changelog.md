## 2026-11-04 — Permission cards: the Required badge wraps at every size, and narrow phones stack (goodparts-5kdf, reopened)

- #1387 stacked the cards only from the accessibility sizes. On TestFlight at a large non-AX
  size, the Microphone card's Required badge still ran under the Continue pill. The overlap is
  about width, not only the AX sizes. With the default text on an iPhone 17 the badge already
  reached into the gap before the pill.
- The title row now wraps at every size, with the title shrinkable and the text column at
  `minWidth: 0`. The badge drops to its own line only when it does not fit beside the title.
- The card also stacks below the AX sizes when the text column beside the pill is narrower than
  the longest title word ("Notifications"). On an iPhone SE at xxxLarge that word broke
  mid-word. `stacksPermCard(fontScale, windowWidth)` in `permCardLayout.ts` computes that column
  from the screen width, the fixed chrome, and the "Continue" label's width. The word and label
  widths are advance widths from the DMSans Bold font file, scaled by the font scale. The
  title width also counts the in-app Display text size (`textScale`), which scales the headline.
  The fixed 11pt pill label is scaled by the OS scale only.
- `src/` only, so it ships by OTA.

## 2026-11-04 — The onboarding permission cards stack at accessibility text sizes (goodparts-5kdf)

- At AX3 on TestFlight 114, each permission card's title and Required badge ran under its
  Continue pill: the card was a fixed row of icon, text and control, and the title row did not
  wrap.
- From the accessibility sizes (`stacksRowValue`, OS font scale 1.6 and up, as settings rows
  since goodparts-v7i), the card stacks, all left-aligned: the icon, then the text at the card's
  full width, then the control. Beside the icon, "Notifications" still broke mid-word. The title
  row wraps there, so the badge takes its own line. The unavailable note loses its width cap.
- Below the accessibility sizes the layout is unchanged. The decision lives in the pure
  `src/components/onboarding/permCardLayout.ts`. `src/` only, so it ships by OTA.

## 2026-11-04 — No cloud transcription or analytics on Firebase Test Lab devices (goodparts-p71g)

- Play's pre-launch report installs every new Android build on Firebase Test Lab devices, and its
  crawler records takes. goodparts-47tz found those robots behind most no-entry accounts, with
  cloud-transcribed takes and PostHog persons that were not people.
- New local Expo module `modules/test-lab` (Android only) reads the system setting
  `firebase.test.lab`, which Google documents as Test Lab's marker. The rule lives in the pure
  `src/services/testLabState.ts`: only the exact value "true" counts, iOS never reads, and a read
  that throws counts as a person's device. GOO-1112's JS-only `prelaunch_build` signal (the
  robot's emulated OnePlus 8 Pro) also counts, so binaries older than the module are covered by
  OTA. Its `emulator` signal does not, because it also matches a developer's own emulator.
  `src/services/testLab.ts` decides once per launch.
- On Test Lab, `cloudVoicePausedGate` holds a cloud take before anything is read or sent: the
  card shows paused, the WAV stays, nothing is failed. No switch releases it. On-device takes
  are untouched. PostHog's `ensureClient` builds no client, so consent cannot open analytics.
- The fingerprint does not move (iOS `5a11c0d4…`/226, Android `195fb26a…`/181): the strict
  preset hashes no local module under `modules/`, audio-focus included. The detection still
  needs the native module, so it works only from the 1.0.6 store build. An OTA of this JS to an
  older binary is safe: `requireNativeModule('TestLab')` throws there, and only the build
  signal decides.

## 2026-11-04 — Dynamic Type ratchet: type tokens on the most-read screens (goodparts-v7i)

- A ratchet in `src/design-tokens/__tests__/tokenAdoption.test.ts` counts raw `fontSize: <n>`
  literals in `src/` and `app/`. It fails if the count rises above `FONT_SIZE_LITERAL_BASELINE`
  (100). It also fails if the count falls without the baseline being lowered. So every
  removal must lower the baseline, and the count can only go down. The audit found 145.
- 45 literals moved onto type tokens, so they now follow the in-app Text Size setting and render
  in DM Sans. Home: the entry card, day header, prompt card, record hero, pending-take peek, merge
  banner, offline banner and Pro pill. The entry screen: back link, status badge, transcript
  toggle and analysis sections. Settings: the avatar, rows and footers. Also the section-head link, the part chip, the
  Parts and Insights titles and the record modal.
- Two serif headlines were below the title3 floor (GOO-446): the day header (18) and the prompt
  card (19). Both now use `type.title3`.
- Fixed heights are now `minHeight` (A11Y-12, A11Y-13): the prompt card's record button and the
  app top bar row. The bar is absolute, so it measures how far the row grows
  (`appTopBarRowOverflow`). It adds that to the peek height that screens pad by, so a taller
  row never covers content (GOO-368).
- AX3 screenshots found two more defects, both now fixed. At accessibility sizes a settings
  row puts its value under the title (`stacksRowValue`, OS font scale 1.6 and up). Before, a
  value such as "Default" kept its width and the title broke mid-word ("typogra / phy"). Section
  eyebrows wrap instead of truncating ("PARTS THAT SHO…").
- `maxFontSizeMultiplier` 1.3 only where the layout cannot grow: the Pro pill and the entry
  status badge.
- The record timer numeral and icon glyph sizes stay literal. DepthConsentSheet is not touched:
  it is the signed-off consent surface. The scale in `typography.ts` is unchanged.
- `src/` and `app/` only, so OTA-safe.

## 2026-11-04 — The letter screen's free-entries line names its Try again button (goodparts-zqph)

- A typed letter refused for the free entries said "tap Retry", the journal card's button, but the
  letter screen's button reads "Try again". It now says "You’re out of free entries. Subscribe, then
  tap Try again to save this one." (`LETTER_COPY.failedTrial`, built from the same constant as
  `tryAgain`). The journal's `SAVE_GATE_MESSAGE` is unchanged. The coordinator made the copy call.
- `letterPhase.test.ts` pins the line to the button's label; `LetterScreen.test.tsx` checks both
  show together. The daily-limit line still says "Tap Retry tomorrow" there; left as it is.

## 2026-11-04 — Five free entries before the paywall, on iPhone and Android (goodparts-npww)

- A new user records five entries again before the paywall, on both platforms. The paywall that
  follows still offers the store's 3-day trial on Annual where the store allows it. From
  goodparts-7sf (iOS) and goodparts-91h (Android) the trial had replaced the entries and the
  paywall opened on the first record tap; a funnel trace found 2 of 58 signups ever saved an
  entry, and none subscribed.
- `usesStoreTrial` is gone, with the `os` argument it took through the gate, the trial moment, the
  reveal and the gate-rejection copy. The "one free entry left" and "last free entry" notices, the
  parts reveal and `SAVE_GATE_MESSAGE` are back on both platforms, typed letters included;
  `STORE_TRIAL_SAVE_GATE_MESSAGE` and `LETTER_COPY.failedStoreTrialGate` are retired. No new
  strings. An unread entitlement still fails open, now everywhere.
- The server limit was 5 throughout: no migration. Decision 042 has its third amendment.
  `src/` only; fingerprints unchanged.

## 2026-11-03 — Motion regressions from #1378 fixed forward (goodparts-gdq)

- The take just stopped now enters on a device. `useReduceMotionLive` started at null on every
  mount, so the peek, which mounts after Stop, appeared at once. Then it "animated" from shown to
  shown. The hook now seeds a new mount from the last reading any mount saw. Before the first
  answer it is still null, so an unknown setting still means no motion.
- The hand-off toast no longer dismisses the next one. A second completion hides the toast while
  the provider coalesces; an exit still running then emptied the merged queue. Hiding the toast
  now drops its exit.
- Reduce Motion turned on mid-move finishes the move at once. The toast's exit dismisses rather
  than leaving the toast up for good, and a sliding recording sheet goes at once.
- A home card whose dismiss leaves it in place unfolds again. The fold now writes full height and
  opacity back, instead of leaving the card on screen with no height.
- Each fix has a regression test that fails on main. `src/` only, so OTA-safe.
## 2026-11-03 — Motion: sheet hand-off, card exits, toast swipe, one loop rhythm (goodparts-jss)

- On Stop, the recording sheet slides down on a timing curve (`Motion.gentle`, ease-out) instead
  of vanishing in one frame. The take just stopped fades in at the top in the pending-take peek.
  `recordingSheetPresence.ts` keeps the sheet mounted (open, closing, hidden) until Gorhom's
  `onClose` reports, with a fallback timer. A take started during the slide gets a new sheet.
  While it slides, the sheet keeps the look it had when the take ended. The peek animates only
  its own opacity and offset; its measured height stays instant (GOO-368).
- Dismissed home cards fold away: the trial notice, the completion card, the Ago card and prompt
  cards ("Stop asking this"). `CardExit` fades the card and collapses its height, then runs the
  card's dismiss, so the cards below close the gap instead of jumping.
- The foreground hand-off toast slides up out when its time is up. An upward swipe sends it off
  early (`PanResponder`, no new dependency). VoiceOver's escape gesture does the same.
- The activity progress bars (JobStatusCard, the peek strip) ease between values (`ProgressFill`,
  scaleX on the UI thread) instead of jumping.
- The processing loops share one beat: `Motion.breathe` (1500ms) for the ring's revolution, the
  working pulse, the stage halo and the pending shimmer. `spin`, `pulse` and `drift` are retired.
- An Eyes-closed take buzzes a Warning haptic at the 30-minute warning, which it cannot show as text.
- Timing curves only (DESIGN.md: no springs). Under Reduce Motion, and while the setting is still
  unknown, every new move is instant (`timingUnlessReduced`).
- `src/` and `app/` only, so OTA-safe. Fingerprint unchanged.
## 2026-11-03 — Native sheets and the native overflow menu (goodparts-i4h)

- More ways to begin and the relationship picker are native form sheets instead of faded-in
  Modals. Each is a stack route (`app/more-ways.tsx`, `app/relationship-picker.tsx`) with a
  grabber, detents and swipe to dismiss. More ways fits its rows. The picker opens at 60% and drags
  to full. Options are in `src/components/navigation/stackTransitions.ts`.
- A route cannot carry closures or live state through its URL. So `src/components/sheets/sheetBridge.ts`
  holds the caller's props in a zustand store. The caller keeps its `visible` API. The route
  (`useSheetRouteHost`) clears the entry before it leaves, so the caller hears exactly one callback.
  A choice's callback runs after the sheet has left, so a pushed screen lands under it, not inside it.
  A swipe down calls `onDismiss`. A route opened with no entry, as by a deep link, goes back or home.
- The GOO-977 focus trap and return are kept: the sheet content keeps `accessibilityViewIsModal`
  and the escape gesture, and focus returns to the trigger on close. A VoiceOver pass is pending
  on TestFlight.
- The ellipsis menu (GOO-366) on iOS is a native pull-down from `@expo/ui/swift-ui`
  (`ContentMenu.ios.tsx`), with the system destructive style and dividers between groups. Android keeps the bottom panel (`ContentMenuPanel.tsx`). What the menu offers and every
  accessible name come from `contentMenuModel.ts`, shared by both, so they cannot drift.
- The sheets measure their home-indicator inset with a bottom-edge `SafeAreaView` instead of
  adding the window inset. A sheet floating clear of it (iOS 26) gets none, so no doubled gap. A
  sheet on the bottom edge (iOS 18, the full detent, Android) gets the inset.
- Scroll views in the sheets and the panel no longer bounce when their content fits (MOT-13).
- DepthConsentSheet is unchanged. It is the consent sheet Nick signed off (GOO-978, GOO-711), and a
  consent surface does not change shape for HIG polish.
- No new native dependency: `@expo/ui` was already installed. `src/` and `app/` only, so OTA-safe:
  fingerprints unchanged (iOS 5a11c0d4, 226 sources; Android 195fb26a, 181).
## 2026-11-03 — Navigation fixes: back labels, tab reselect, splash gate (goodparts-avw)

- Back labels come from navigation state, not a literal. `useBackLabel()` in
  `src/components/navigation/backLabel.ts` names the tab that Back returns to (Journal, Parts,
  Mentions or Insights). If Back returns anywhere else, it shows a bare chevron that VoiceOver reads
  as "Back". Entry, part, mention and insight detail use it. They used to say "Journal" even when
  Back went to a part or an insight. goodparts-qzz moves these screens to native headers and
  deletes the file and its four call sites.
- Tapping the current tab scrolls it to the top. Each tab screen's ScrollView uses
  `useTabScrollToTop()`. The iOS TabView now runs uncontrolled, so a reselect reaches
  `onSelectionChange`, because a controlled `selection` drops a same-value set. When JS changes
  the tab itself, the TabView remounts on the new selection.
- The iOS tab bar height comes from the safe area: 54 plus the bottom inset. A Face ID iPhone
  keeps its 88. A home-button iPhone loses the empty 34pt band.
- Leaving the splash for Home or onboarding fades (200ms) instead of pushing. The delete review
  rises from the bottom and now leaves downward, and a swipe down dismisses it
  (`src/components/navigation/stackTransitions.ts`).
- Nick approved this on 2026-11-03: the 1.4s splash hold runs only on a first launch before
  onboarding. A returning person and anyone with Reduce Motion on go straight to Home or
  onboarding (`launchSplashHoldMs`). The hold still runs at most once per process (GOO-1108).
- `src/` and `app/` only, so OTA-safe.
## 2026-11-03 — Native time picker, reminder switches and appearance override (goodparts-3vp)

- Reminder time: the hour and minute steppers are gone (HIG-03, A11Y-15). Reaching 21:00 from 09:00
  took 12 taps, minutes moved in fives, and VoiceOver read a bare number. `ReminderTimePicker` now
  uses @expo/ui, already in the binary. On iOS it is SwiftUI's compact `DatePicker` with
  `hourAndMinute`. On Android a row opens Material 3's `TimePickerDialog`, with 24-hour taken from
  the locale. Any minute is allowed. `src/components/settings/reminderTime.ts` converts the time in
  local time, the zone both pickers use.
- The two reminder toggles, Enable reminders and Show the question in reminders, are RN `Switch`
  with their accessibility labels, like app lock (HIG-09). The drawn track and knob styles are gone.
- Going deeper keeps its checkbox. Nick confirmed GOO-978 stands, so HIG-19 is not taken.
- In-app Light and Dark call `Appearance.setColorScheme`, and System passes `'unspecified'`
  (HIG-05). RN 0.88 takes that string in place of null, and its native setters read a string.
  Alerts, the share sheet and the keyboard now follow the in-app theme. `applyAppearanceOverride`
  runs where the scheme is set (hydration and `setScheme`), not in the render effect. From the
  effect, a switch back to System would leave `useColorScheme()` on the forced value.
- Android's `Switch` ignores hitSlop, so both reminder switch rows are reach-only `Pressable`s, as
  app lock's is. The `Switch` is still the single accessible control. The picker's transport date moves past a
  spring-forward gap, so 02:30 never reads back as 03:30 (review threads on #1375).
- Tests cover the time helper (DST gap included), both platform pickers and the fallback, the
  screen's single-change save, the reminder switches and their rows, and the override on load, on change
  and against a late load.
- `src/` and `app/` only, no new dependency, so OTA-safe: fingerprints unchanged (iOS 5a11c0d4,
  226 sources; Android 195fb26a, 181).

## 2026-11-03 — No empty band above iOS page sheets (goodparts-acg)

- `modalTopInset(windowTop, presentation, os)` in `src/components/primitives/modalTopInset.ts`
  decides a modal's top inset. An iOS page sheet already starts below the status bar, so it gets
  0. An iOS full-screen modal gets the window inset. On Android, where `pageSheet` renders full
  screen and edge to edge (GOO-493), every modal gets the window inset.
- Four sheets added the window inset of about 59pt, which left an empty band above each header.
  They now use the helper: Reflect (RecordModal), the merge picker in part settings, the consent
  sheets through `sheetInsetPadding`, and PaywallView. PaywallView takes a `presentation` prop
  (default `fullScreen`), and Settings passes `pageSheet`. The recording flow's full-screen paywall
  is unchanged.
- Tests cover the iOS sheet, iOS full-screen and Android cases for the helper, the consent padding,
  RecordModal and PaywallView.
- `src/` and `app/` only, so OTA-safe: fingerprints unchanged (iOS 5a11c0d4, 226 sources; Android
  195fb26a, 181).
## 2026-11-03 — Contrast fixes in the token layer (goodparts-0i1)

- New `textOnAccent` ink, `#16130e`, for text and spinners on the accent and accentDeep fills. White
  measured 2.67:1 on the light accent and 3.81:1 on light accentDeep; the new ink measures 6.93:1 and
  4.87:1 (dark: 8.54 and 6.93). The accent fills keep their values. Eight components move from
  `textOnPrimary` to `textOnAccent`: AskJournalScreen, DecisionCard, MergeCandidateBanner,
  PersonMergeCandidateBanner, PendingTakePeek, JobDonePanel, PermissionsActionRow and the activity
  badge.
- PartChip labels: `chipLabelColor` in `src/design-tokens/contrast.ts` keeps the role tone for the
  dot and the tint. It sets the label to the nearest color on the same hue that reaches 4.5:1 over
  the tint on every chip host. On the light palette it darkens toward black; on dark it lightens
  toward white. A tone that is not six-digit hex gets textPrimary.
- Dark `textMuted` `#8e9a83` → `#9aa591`: the tab bar's inactive labels measured 3.95:1 on
  surfaceFloating. They now measure 4.55:1. textMuted is still the dimmest text role.
- The offline banner sets textPrimary: textSecondary measured 3.92:1 on surfaceDeep.
- `contrastPairs.test.ts` checks every token text/background pair, both ink/fill pairs and every
  chip tone in both palettes against AA.
## 2026-11-03 — The record path stops blocking the JS thread (goodparts-bs5, PR A)

- Cloud upload (PERF-03) reads the take with `File.bytes()` instead of a base64 string decoded in a
  JS loop. `exactArrayBuffer` hands supabase-js the read's own buffer and copies only a slice, a
  shorter view or a SharedArrayBuffer. The old decode took 55–59 ms per maximum-size take on V8
  with JIT; Hermes has no JIT, so on a phone it took longer.
- Saving a take (PERF-04) writes the WAV in batches of about 1 MB (`writeWavChunks`) and yields to
  the event loop between them, so a long take no longer freezes the UI after Stop. The mic's 2 KB
  (Android) and 16 KB (iOS) chunks were each a separate native write. A batch is joined only when
  it is written (`chunkBatches`), so the take is never copied in full. The yield runs only in the
  foreground (`yieldWhileActive`): Android pauses JS timers in the background, and a background
  auto-stop must finish writing and persist its job rather than wait at a timer.
- The take's timer and partial transcript (PERF-01) move to their own `RecordingTimerContext`
  (`useRecordingTimer`). A React profile of one 60 s take with six `useRecording()` consumers: 360
  consumer renders before, 0 after; the timer itself renders 60 times both ways.
- `src/` only, so OTA-safe: fingerprints unchanged (iOS 5a11c0d4, 226 sources; Android 195fb26a,
  181).
## 2026-11-03 — The pipeline and render path stop re-rendering for nothing (goodparts-bs5, PR B)

- The curiosity widget (PERF-02) publishes only when its question changes. The home-prompt
  provider, which the React Compiler skips, keeps its context value until an option's content
  changes (`promptOptionsSignature`), so a store change that leaves the options as they were no
  longer re-renders home and the prompt screen.
- A pipeline status event that repeats the stored record (PERF-06) changes nothing, so neither a
  duplicate realtime row nor a 4 s poll tick replaces the `pipelineStatuses` map. A repeated
  finish with no time of its own keeps the first finish time.
- Pipeline job hints and `formatEntryDate` (PERF-07) format with a `zonedFormatter`: one
  `Intl.DateTimeFormat`, rebuilt when the device's UTC offset changes, not a `toLocale*String`
  call with options per row.
- The RevenueCat context value (PERF-05) is memoized: the provider is uncompiled and re-renders on
  journal-store changes, and each new object re-rendered every `useRevenueCat()` reader.
- Mention detail (PERF-10) is a FlatList: up to 100 appearance rows no longer all mount during the
  push animation.
- Import review (PERF-11) numbers its rows in one pass (`includedNumbers`) instead of an
  `indexOf` per row. Rows are memoized on primitive props, and the screen's toggle is stable, so a
  tap re-renders only the rows whose status or number moved.
- `src/` and `app/` only, so OTA-safe: fingerprints unchanged (iOS 5a11c0d4, 226 sources; Android
  195fb26a, 181).
## 2026-11-03 — VoiceOver fixes from the accessibility audit (goodparts-rmr)

- ContentMenu and RelationshipPicker (A11Y-01, A11Y-02): the backdrop no longer wraps the sheet as
  a "Close menu" button. It is a sibling behind the sheet, a tap target for sighted users only
  (`accessible={false}`, `importantForAccessibility="no"`). The sheet is `accessibilityViewIsModal`
  and closes on the VoiceOver escape gesture, as MoreWaysSheet already did.
- InlineError (A11Y-06) speaks its own message on iOS, where VoiceOver reads neither its alert role
  nor its live region. The four callers that wired `useAnnounceError` by hand drop it. A new
  `announce` prop (default `liveRegion`) keeps it quiet where another announcer owns the moment:
  RecordModal (useFailedSaveAnnouncement, afterRecordTap) and App Lock's cancel line, which would
  otherwise cut off a failed take's announcement on the same return (GOO-738).
- JournalEntryCard (A11Y-09) adds its status hint ("Needs attention", "Still processing") to its
  spoken name. ActivityDrawer rows (A11Y-10) say the job's headline status and, while running, its
  percent, with "Opens job details" as the hint.
- The collapsed recording sheet's timer (A11Y-11) offers an activate action that expands the sheet;
  its label ends "Double-tap for details." instead of asking for a swipe VoiceOver cannot make.
- Header roles (A11Y-14) on the Parts, Insights and Mentions titles, every settings sub-screen
  title and the SectionHead title. CollectionStateView's load error (DS-05) heads with its title,
  is a live region, and speaks on iOS; RefreshErrorBanner speaks when it appears.
- `src/` and `app/` only, so OTA-safe: fingerprints unchanged (iOS 5a11c0d4, 226 sources; Android
  195fb26a, 181).
## 2026-11-02 — GoodParts 1.0.5: a listing update on the current app (goodparts-xlw)

- `app.json` version 1.0.4 → 1.0.5 so a new store build can carry the 1.0.5 App Store version:
  the curiosity-loop screenshots (goodparts-xlw) and the new keyword field (goodparts-xp0). Nick
  chose on 2026-11-02 to ship it now as a listing update, ahead of the GOO-991 share card.
- No app code changes; everything since build 110 already reached 1.0.4 by OTA. The version is a
  fingerprint input, so the runtime moves: iOS c7099a3c → 5a11c0d4 (226 sources), Android
  bdf17d66 → 195fb26a (181). From this merge, OTAs publish for the new runtimes only; 1.0.4
  installs stop receiving them until they update. Android has no 1.0.5 build yet, so Android OTAs
  pause until the next Android store build.
## 2026-11-02 — The Record beat stops promising an hour (goodparts-y97)

- Onboarding's "How it works" Record step offered up to an hour of talking. A take stops at
  `RECORDING_MAX_DURATION_SEC`, 30 minutes, so the line now reads "Talk freely, for a minute or
  half an hour." (Nick approved the wording on 2026-11-02). goodparts-xlw fixed the same claim in
  the store screenshot caption; `feature-onboarding.md` follows. `onboardingStepCopy.test.ts` ties
  the copy to the cap. goodparts-web's help articles never carried the claim, and its marketing
  ban test already refuses it.
- `src/` only, so OTA-safe: fingerprints unchanged (iOS c7099a3c, 226 sources; Android bdf17d66,
  181), the live production runtimes.
## 2026-11-02 — The bind report names bind-session's two nonce refusals (goodparts-c4q)

- bind-session (goodparts-6dg, v12) can answer 403 `nonce_missing` (R1: a raw nonce beside a
  claimless GoodParts Apple token) and, once `APPLE_NONCE_REQUIRED_APPS` names goodparts, 403
  `nonce_required` (R2). `sessionBind.ts`' fixed vocabulary lacked both, so Sentry filed them as
  `code: other`. Both join it and are reported like the other token refusals: a warning tagged with
  the code, no retry. No user-facing copy.
- `src/` only, so OTA-safe: fingerprints unchanged (iOS c7099a3c, 226 sources; Android bdf17d66,
  181), the live production runtimes.
## 2026-11-01 — Store screenshots lead with the curiosity loop (goodparts-xlw)

- Apple Ads from 12 Oct to 1 Nov: 1,556 impressions, 21 taps, 3 installs (about 14% of taps
  installed). The store page loses visitors after the tap, so the iPhone set now shows the loop
  first: a question from the journal, answering by voice, then the parts that showed up. Parts,
  one part over time, and insights follow.
- New finals at 6.9-inch (1320 × 2868) and 6.5-inch (1242 × 2688), with their unedited captures,
  in `docs/app-store/screenshots/1.0.4-curiosity-loop/`. Its README holds the frame list,
  captions and provenance.
- Captured from a 1.0.4 Release simulator build on a local stack with one synthetic account per
  device. No production data or services were used.
- `docs/app-store/release-checklist.md`: an image may add one headline band above one unedited
  direct capture. Fake or edited UI, pasted device frames and non-iOS status bars stay banned. The
  content order is now the curiosity loop. Nick decided both on 2026-11-01.
- Frame 2 shows the real "OPENING MIC" state: the simulator had no microphone input (Nick's call).
- Not uploaded. The App Store Connect upload follows once Nick has seen the finals.

## 2026-11-01 — On Android, the 3-day Play trial on Annual replaces the five free entries (goodparts-91h)

- Play's offer `free-trial-3d` on the base plan `annual` (one phase, P3D free, new customers only)
  went Active on 2026-10-31. Plan item T3 of goodparts-ei2; follows goodparts-9yw.
- Android gates recording the way iOS has since goodparts-7sf: `usesStoreTrial` is true for both
  stores, so the paywall shows on the first record tap and `entitlementKnown` is read. Fail-open
  is kept (RevenueCat unsettled or failed, catalog unavailable, paywall switch off, entitlement
  unread), and the server limit of 5 stays the backstop. Only a platform with no store (web)
  still counts free entries; the reveal and both free-entry notices run nowhere that ships.
- The paywall offers the trial on Android when the annual product's `defaultOption`, the option
  `purchasePackage` buys, starts with one free 3-day phase (`androidAnnualTrialCandidate`). Play
  hands RevenueCat only the offers this Google account is eligible for and picks the longest free
  trial as the default, so no eligibility call is made (RevenueCat's guide: the check "will not
  return a valid eligibility on Android"). The price after the trial is the option's full-price
  phase: on Play the product's `priceString` reports the default option. An ineligible account
  or an offer not yet live leaves the base plan as the default, and the paywall reads as before.
- Copy: the subheadline, the Annual line and the CTA reuse the iOS strings as they are. The
  billing terms gain a Google Play twin of the iOS 3.1.2 clause (no 24-hour rule; cancelling in
  Google Play). Android save-gate copy is `STORE_TRIAL_SAVE_GATE_MESSAGE` and
  `LETTER_COPY.failedStoreTrialGate`, as on iOS.
- `src/` only, so OTA-safe; no lockfile change.

## 2026-11-01 — Home survives a prompt the vault returns without a text (goodparts-e6v)

- The 1.0.4 store builds (iOS 109, Android vC23) crashed the Journal tab on launch for Nick's
  Moto G and for Apple's review devices: `TypeError: Cannot read property 'trim' of null` at
  `promptNovelty.ts:41`, in `usePromptNewChips` → `newChipIds` → `promptContentKey` (Sentry
  GOODPARTS-ANDROID-16, GOODPARTS-IOS-24/25; every event `is_embedded_launch=true`). The
  ErrorBoundary caught it, so the app showed its error view where Home should be; a take recorded
  in onboarding did process (the entry reached `enriched`), but there was no journal to continue
  to. Not the 2026-10-31 OTAs (#1305, #1306): the crash was in the embedded bundle, and rolling
  an OTA group back would not have reached it.
- `prompts.text` is nullable and every open row in production carries a text, so the null comes
  from the vault read path (`/vault/v1/prompts` through the sealed opener); that is a worker-side
  fix of its own. The app now tolerates it: `loadPrompts` maps a null text to `''` and drops any
  prompt whose text is blank before the store sees it, so no blank card or New chip renders;
  `promptContentKey` keys a null text as empty instead of throwing. Regression tests in
  `journalPrompts.test.ts` and `promptNovelty.test.ts`.
- `src/` only. iOS `c7099a3c…` (226 sources) and Android `bdf17d66…` (181), unchanged. OTA-safe
  for every 1.0.4 install; Apple's review launches the embedded bundle, so the fix also needs a
  new iOS production build to reach a reviewer's first launch.

## 2026-10-31 — A launch bind that fails on the network is tried again (goodparts-a7x)

- GOO-857 gate G2: 11 anonymous iOS sessions since 10-01 never got the `app` claim. 9 came from
  builds below 104, whose embedded bundle predates the launch bind, on their first launch only;
  OTA cannot reach them. The other 2 (build 106 on 10-21, build 105 on 10-24) did bind, and the bind
  failed on the network: a timeout behind the RU throttle (GOODPARTS-IOS-22, `site=launch`) and a
  dropped connection. The binder allowed one attempt per session per process, and both were
  single-launch sessions, so nothing tried again.
- `createLaunchBinder` (services/sessionBindLaunch.ts) now retries a launch bind that ended
  `failed` or `error`, for the same session, after 30 s, 2 min, 10 min, then every 30 min, six
  retries in all (`LAUNCH_BIND_RETRY_DELAYS_MS`). Each retry rereads the session, the bound marker
  and the sign-in flag first.
- Foreground only, checked when the delay ends and again just before the bind: a retry that finds
  the background waits, due, for AppState `active`. The retry never stacks with another attempt on
  the session: a bootstrap during one shares it, and a bootstrap attempt replaces a retry still
  waiting or reading its session. An attempt that settles after another session took over
  schedules nothing, so it cannot replace that session's retry. A bootstrap that finds another session, or none,
  cancels it. A retry whose own session read fails or finds none moves on to the next delay:
  auth-js reads an expired token whose refresh failed on the network as no session (Sentry on #1308).
- Each retry leaves a `launch bind retry` breadcrumb (`attempt`, `after`). The bind's own report
  carries the failure reason, now under `site=launch-retry`. After the last retry it gives up with
  one `launch bind gave up` warning (`attempts`, `after`). No ids in any of them.
- A retry that binds starts the refresh it owes, unless a bootstrap joined it: that bootstrap starts
  it once its own reads settle, so the refresh never holds the session lock under them. The launch
  attempt still leaves its refresh to the bootstrap.
- `src/` only. iOS `c7099a3c…` (226 sources) and Android `bdf17d66…` (181), unchanged. OTA-safe.

## 2026-10-31 — Deleting the account returns the app to onboarding (goodparts-auq)

- Nick: after Delete my account and data the app reopened on the journal. The deletion cleared
  onboarding's saved step (GOO-1108) and the trial notices (GOO-1151), but not
  `goodparts:onboarding-complete`, so the root route sent the fresh anonymous account to the
  journal. `forgetOnboarding` (services/onboardingReset.ts) now clears the finished flag, the
  saved step, the onboarding answers and the first-completion handoff, each on its own and never
  rejecting. Settings already replaces to `/` after a confirmed or partial deletion, so both land
  on onboarding.
- Settings now dismisses to the root stack before that replace (`returnToStart`,
  src/navigation). Settings sits above `(tabs)`, so a plain replace left the journal under
  onboarding, and Back returned to it (Copilot on #1305).
- The answers clear through the profile's update queue, so a seed stamp in flight cannot write
  them back, and the listeners hear the empty profile.
- The first-completion handoff was device-scoped on purpose (GOO-381). A deletion now resets it
  too, since the fresh account starts like a new install. Signing out still keeps it.
- Device preferences stay: appearance, App lock, read-aloud, eyes-closed recording, reminders and
  the transcription choice. So do the seed and reminder question histories, which only stop a
  question repeating soon.
- `src/` only. iOS `c7099a3c…` (226 sources) and Android `bdf17d66…` (181) equal a clean main
  measured in the same environment. OTA-safe.

## 2026-10-31 — A recording start no longer re-locks the app on Android (goodparts-81y)

- Nick, on Play vC23: with App lock on, the first recording in onboarding brought the biometric
  prompt back the moment the mic opened, and it looked like a lock loop. The Moto G logcat shows
  the mechanism: every recording start called `requestRecordingPermissionsAsync`, and Android
  launches `GrantPermissionsActivity` even for a permission already granted. It finishes at once,
  but `MainActivity` pauses and resumes for ~90ms (`onHostPause` 16:56:06.388, `onHostResume`
  16:56:06.476), React Native reports `background` then `active`, and `AppLockGate` locked and
  prompted (`AuthSession` created 16:56:06.754, 38ms after `AudioRecord start`). The biometric
  prompt itself moves no `AppState` on this device, so the gate's own prompt was not the cause.
- The start now reads the permission first and asks only when it is not granted, so a granted mic
  launches no activity at all; the ask, when still needed, runs inside `duringPermissionPrompt`
  (GOO-1108), so the gate reads the pause as the dialog, not a leave. The same wrap covers the
  other three places that ask: the Settings microphone row, the Reminders notification ask, and
  the push-token request. A real Home press still locks: no dialog is open then, and more than
  30s away behind a dialog still locks on return.
- The take survived the lock in the capture (`AudioRecord` 16:56:06.716–16:56:17.966, ended by a
  stop, not an auto-stop): the pause arrived before the take was live, so the auto-stop decision
  was `none`. A third prompt in an earlier run (16:39:47) followed a real pause with no permission
  activity, which is the lock working as designed.
- Production 1.0.3 carries the same `AppLockGate.tsx` and `recordingStartPrepare.ts`. JS only:
  fingerprints unchanged (iOS `c7099a3c…`, 226 sources; Android `bdf17d66…`, 181 sources; the
  Android hash is the runtime the Moto G reported), so the fix ships by OTA.
## 2026-10-31 — Home's cards arrive with a short entrance (goodparts-5gj)

- Nick, on build 109: the Journal tab's cards appeared with no motion. Each card on home (the
  "this day" echo, the insight, every prompt card, every Recent row) now fades in and drifts up
  8pt into place over `Motion.gentle`, top to bottom, 40ms apart, with the stagger capped at the
  sixth card so a long list never waits on its tail. The completion card keeps its own entrance.
- Only opacity and translateY animate, on the native driver. The entrance plays when a card
  mounts: a first visit, or a card the screen keys anew (a new prompt, entry, insight or echo).
  Re-renders and tab returns keep the card mounted, so they never replay it.
- The splash's redirect pushes the tabs in, and on a cold start the cards mount during that slide,
  where an entrance would play unseen. `useScreenEntered` holds them until the root stack's
  `transitionEnd`, or 600ms when no push ends (App lock's remount, a test). A held card takes no
  taps and no screen-reader focus, and its slot is read when the entrance starts, not when it
  mounted, since a card loading above it during the hold moves it down one.
- Reduce Motion keeps a `Motion.fast` fade with no drift and no stagger. The live hook is `null`
  until its async check resolves, and cards on a cold start mount in that window, so the decision
  falls back to Reanimated's launch-time value until the live one is known.
- The timing math is the pure `cardEntranceMotion.ts`, under the coverage gate; `CardEntrance`
  wraps a card, and `JournalTabCardEntrance.test.tsx` checks which cards get one, in what order,
  and that only a card arriving later plays another. JS only: fingerprints unchanged (iOS
  `c7099a3c…`, 226 sources; Android `bdf17d66…`, 181 sources), so it ships by OTA.

## 2026-10-31 — Settings opens again: a root Stack screen, not a hidden tab (goodparts-0fa)

- On every SDK 58 build (TestFlight 108 and 109, Play vC23) the gear blinked and landed on the
  journal. Settings was `<Tabs.Screen name="settings" options={{ href: null }} />`; expo-router 58
  maps `href: null` to `hidden: true`, and the bottom-tab navigator replaces a focused hidden tab
  with the first visible one. expo-router 57 only hid the button. Nothing threw, so Sentry saw
  nothing.
- `app/(tabs)/settings.tsx` moves to `app/settings/index.tsx`, a root Stack screen
  (`settings/index`, sliding in from the right like its sub-screens). The gear pushes it and back
  pops it. Every `/settings/...` route and the widget's `goodparts:///settings/curiosity-widget`
  link resolve as before.
- With nothing self-headed left inside the tab group, `SELF_HEADED_ROUTES` and
  `shouldRenderAppTopBar` go. Settings pads by the raw safe-area insets, its bottom matching
  `SettingsScreen` now that no tab bar sits under it.
- `settingsRouteContract.test.ts` fails on the old layout (3 of 4) and passes now. OTA-safe: JS
  routes only, fingerprint unchanged.

## 2026-10-31 — The export screen says what it leaves out in plain words (goodparts-8vb)

- Settings › Export your data: the caption's "Left out" list used operator terms (pipeline jobs,
  RevenueCat event and claim records, device tokens). It now reads "Not included: our internal
  processing records, billing system records, search data built from your entries, notification
  tokens for your devices, audio recordings, and fields only our staff can see." Copy approved by
  Nick on 2026-10-31. The export file itself is unchanged.
- `ExportScreen.test.tsx` holds the new line. OTA-safe: one string in `app/settings/export.tsx`.

## 2026-10-31 — A push-token request timeout is a warning, not an error (GOO-966)

- `isTransientPushTokenServiceError` now treats `fetch failed` with "timed out" as transient, as
  it already did with "network connection was lost". Sentry GOODPARTS-IOS-1S ("The request timed
  out." while fetching the Expo token) was still captured at error level. The match stays narrow:
  a bare `fetch failed` with no transport signature is still an error.
- OTA-safe: `src/` only.

## 2026-10-31 — Decision 042 records that the intro offer went live before 1.0.4 (goodparts-7sf)

- The App Store's 3-day trial on Annual was created on 2026-10-31, before 1.0.4 shipped, by Nick's
  choice, so TestFlight build 109 could be device-tested. Until 1.0.4 is live, iOS 1.0.3 Annual
  buyers get the trial, which Apple's purchase sheet discloses and the 1.0.3 paywall does not.
  Docs only.
## 2026-10-30 — A Legal notices screen in Privacy & data (GOO-914)

- New `app/settings/legal-notices.tsx`, reached from a Legal notices row under GoodParts controls
  (the address, or "Not set"). The field starts with the saved address or else the sign-in email,
  and nothing is sent until "Save and agree", which records the address with the 2026-10-30
  disclosure (`src/services/legalNoticesDisclosure.ts`, hashed and pinned to its version).
  "Turn off" clears it.
- `src/supabase/noticeContact.ts` calls the three RPCs, pinned to the account. The client key is
  the version and the moment of agreeing, so a resend is the same consent.
- The disclosure's bullet is spelled `\u2022` and the screen draws a dot instead (GOO-447 bans the
  glyph from rendered source). The hashed text is unchanged.
- The screen resets on an account change (the GOO-556 pattern): a save or turn-off answered after
  the switch is dropped, so one account's address never shows under another (review).
- OTA-safe: `src/` and `app/` only.

## 2026-10-30 — On iPhone, a 3-day App Store trial replaces the five free entries (goodparts-7sf)

- iOS gates recording on GoodParts Pro, a store trial included: the paywall shows on the first
  record tap (`usesStoreTrial` in `src/data/trial.ts`). Fail-open is kept: no block while
  RevenueCat is unsettled or failed, the catalog is unavailable, or the paywall switch is off.
  The server limit stays 5 as the backstop. Decision 042; decision 007 amended.
- The paywall offers the trial only when the annual product carries one free 3-day intro period
  and the store says this Apple ID is eligible (`annualTrialOffer.ts`, `useAnnualTrialOffer.ts`).
  Then the subheadline, a line under the Annual price, a "Start free trial" CTA and the 3.1.2
  billing terms change. Otherwise the paywall is unchanged.
- iOS save-gate copy: `STORE_TRIAL_SAVE_GATE_MESSAGE`. The parts reveal and both free-entry
  notices are retired on iOS. Android is unchanged: five free entries, its notices, the reveal
  and `SAVE_GATE_MESSAGE`. Copy approved by Nick on 2026-10-30.
- No analytics property added; `paywall_viewed{source:'trial_gate'}` keeps its meaning.
- Review fixes (Copilot):
  - iOS also fails open while RevenueCat holds no customer info for the account (identification
    pending or failed after bootstrap): `isPro` then reads false whatever the account owns. The
    gate takes `entitlementKnown`; Android ignores it.
  - A typed letter refused for the subscription on iOS reads "Saving this letter needs GoodParts
    Pro. Your words are still here: subscribe, then tap Try again." (`LETTER_COPY.failedStoreTrialGate`,
    approved by Nick on 2026-10-30). It has no recording, so it no longer borrows the entry line.
- `src/` only, so OTA-safe. Fingerprints are unchanged: iOS
  `c7099a3c508e846b05ba821665921333675aa48a` (226 sources), Android
  `bdf17d66ce6439f9393755867ba07411aff3ca43` (181 sources).
## 2026-10-30 — Android asks Play for Play's product ids (goodparts-9yw)

- The paywall's direct-products fallback asked Play for the App Store ids
  (`com.feelingmindful.goodparts.annual`, `…monthly`), which Play never has. Ids are now per
  store in `src/revenuecat/productIds.ts`. On Android it asks for `goodparts_pro:annual` and
  `goodparts_pro:monthly`, as RevenueCat's Android app registers them. iOS is unchanged.
- The purchase funnel reported every Android purchase as `other`, because it dropped the base
  plan that names the period. `product_id` now also takes `goodparts_pro.annual` and
  `goodparts_pro.monthly` (the `:` reported as `.`, since enum values are `[a-z_.]`).
- Review fix (Sentry): a restore on Android named only `goodparts_pro`, because the entitlement
  carries the base plan apart in `productPlanIdentifier`. `entitlementProductIdentifier` joins
  them, so a restore reports its period too. Settings' restore and its Pro row use it as well;
  without it the row read "Pro" where it should name the Annual or Monthly plan.
- Not the whole fix. Sentry GOODPARTS-ANDROID-E (ConfigurationError 23) comes from Play: both
  base plans are active but closed to new subscribers in all 173 regions. RevenueCat's Android
  app also has no Play service-account credentials. Both are console changes for Nick. The
  runbook's product table is corrected.
- `src/` only, so OTA-safe. Fingerprints are unchanged: iOS
  `c7099a3c508e846b05ba821665921333675aa48a` (226 sources), Android
  `bdf17d66ce6439f9393755867ba07411aff3ca43` (181 sources).

## 2026-10-30 — Recording WAV and Whisper model writes wait for the handle again (goodparts-7bq)

- Sentry GOODPARTS-ANDROID-14 on 1.0.4+22: `FileSystemFileHandle.writeBytes rejected: file handle
  is closed`. expo-file-system 58.0.12 (SDK 58, #1230) made `FileHandle.writeBytes` and
  `readBytes` async and `File.write` async, with `writeBytesSync`, `readBytesSync` and
  `writeSync` keeping the old behaviour. Two callers fired `writeBytes` without awaiting it and
  closed the handle in `finally`: the recording WAV (`services/recordingEnqueue.ts`), so a stop
  could enqueue an empty or truncated take, and `appendModelRange` in
  `services/whisperModelDownload.ts`, so a model download could be corrupted. Both now call
  `writeBytesSync`. 1.0.3 (SDK 57) is unaffected.
- `test-support/fileHandle58.ts` is a handle mock with 58's behaviour: async `writeBytes` that
  rejects once closed, sync `writeBytesSync`. Every test that mocks `expo-file-system`'s handle
  uses it, and two new tests (every WAV chunk written before close; every model range appended
  before close) fail on the old code with the Sentry message.
- Repo-wide grep: these were the only `writeBytes`/`readBytes` calls; the one `File.bytes()`
  call (journal import) is awaited; no `File.write` calls. BecomingOne (56), Shanks (56) and
  Simple Rituals (57) are not on 58.
- Fingerprint unchanged on both platforms (iOS `c7099a3c…`, Android `bdf17d66…`): `src/` and
  `test-support/` only. Rebuild versus OTA is Nick's call.

## 2026-10-29 — "How this part has been" dates a take by its entry (goodparts-izw)

- `loadPartAppearances` maps the vault's `entries.created_at` to `entryCreatedAt`, present only
  when the worker sends it. The card dates a take by it, an import still by `occurredAt`, and
  either falls back to the earliest link when it is absent or unreadable (a worker before
  goodparts-izw). So a re-analysed August take keeps August even when the read kept only its
  October link.
- Every link of one entry shares a date (a take's entry `created_at`, an import's `occurredAt`),
  so ties sort by the link's own `createdAt`: the latest analysis's stance still counts, whatever
  order the links were loaded in. Before this, a re-analysed import kept the stance of whichever
  link loaded last.
- The cap guard stays. At the load limit the read can drop whole earlier entries, and an older
  worker still sends links only.
- `src/` only, no copy change. Fingerprint `c7099a3c508e846b05ba821665921333675aa48a`, 226 sources,
  the same before and after.

## 2026-10-29 — A deleted entry's held take cannot be queued again while it settles (GOO-1051)

- When this phone confirms an entry's delete, it settles each take held as `entry_deleting`: the
  WAV and the record go, and the card shows the entry-deleted line. A Retry tapped elsewhere, or a
  session (merge) resume, landing between the WAV's delete and the record's used to queue the take
  again. The worker then met a missing WAV and replaced the card's line, and a later Retry sent a
  Sentry event.
- `queueRuntime.settlesInFlight` now gates the take from the settle's first synchronous line until
  it ends, as `discardsInFlight` does for a discard. `heldFromRequeue()` is the one view Retry
  (both of its checks), the session resume and the consent resume read. A Retry in the window
  answers `discarding` and leaves the card to the settle, and a second settle of the same take
  joins the one running.
- The settle upserts the take's card before its line. A uid change mid-settle clears every card,
  and the resume leaves a take being settled without one, so the line used to flip nothing: a kept
  take lost its Retry and Discard until the next resume (Copilot on #1245).
- Pinned by `entryDeletedTakeSettleRace.test.ts`, which holds the WAV delete open with a promise
  the test settles. Without the gate both race cases fail. `src/` only, so it ships by OTA.

## 2026-10-29 — The look-back push switch (GOO-603 AC4)

- New `src/components/settings/LookBackPushRow.tsx` on Settings → Reminders: "Something new to look
  back on", off until turned on. It reads `profiles.part_month_push` and sets it through
  `set_part_month_push`, pinned to the account it read, with this phone's IANA zone so the server
  counts months as the card does. Saves run in order; a failed one rolls back to the value the
  server last confirmed and says so. Turning it on asks for notification permission on this phone
  and registers its token once granted, or notes that this phone won't receive it.
- New `src/supabase/partMonthPush.ts` (100% covered). OTA-safe: src and app only.
## 2026-10-28 — Android 1.0.4 no longer loads the Live Activity widget at startup (GOODPARTS-ANDROID-10, GOO-466)

- Play's pre-launch run of vC21 raised a fatal "undefined cannot be used as a constructor" in
  `src/widgets/EntryProgressActivity.tsx`, then "Cannot read property 'ErrorBoundary' of
  undefined" (GOODPARTS-ANDROID-11) as expo-router rendered the `(tabs)` layout whose module had
  failed to load.
- Cause: up to SDK 57, expo-widgets gave Android a JS stub with `LiveActivityFactoryStub`. SDK 58
  ships a real Android `ExpoWidgets` module (`Widget`, `CustomNotificationFactory`) with no
  `LiveActivityFactory`, so `createLiveActivity` at module scope threw on import. The import
  chain is `(tabs)/_layout` → `LiveActivityBridge` → `services/liveActivity` → the widget.
- `services/liveActivity.ts` now requires the widget module on first use, behind its existing
  iOS-only guard, the same way `curiosityWidget.ts` loads `curiosityWidgetNative`. A test fails
  the widget module on load and asserts Android never evaluates it.
- iOS is unaffected (its native module has `LiveActivityFactory`). The runtime is unchanged:
  iOS c7099a3c, Android bdf17d66.
- GOODPARTS-ANDROID-Y/-Z ("empty Postgrest error" in `consentLedger` and `entryDeleteSweep`) are
  not from SDK 58: vC20's pre-launch run raised the same `consentLedger` failure as "No error
  message", before `fromPostgrestError` named empty errors.

## 2026-10-28 — Expo SDK 58 patch pins for 1.0.4, and the measured runtime (GOO-466)

- expo-doctor flagged seven Expo patch releases published after the SDK 58 commit. Each moves to
  its expo 58.0.20 pin: expo 58.0.20, @expo/ui 58.0.24, expo-dev-client 58.0.16,
  expo-file-system 58.0.12, expo-router 58.0.27, expo-web-browser 58.0.7, expo-widgets 58.0.24.
  expo-doctor now passes 20/20. The lock was rewritten with npm 11.11.0; no `libc` selector was
  dropped.
- The licence sweep's @expo/ui and expo-router entries move to the new versions. Their text is
  unchanged at the publishing commit (expo/expo fdf7ef1f). Notices regenerated: 1050 shipped
  packages, after npm deduped escape-string-regexp.
- Store build only. Runtime measured with the project's @expo/fingerprint 0.21.6: iOS ae6f62a6 to
  c7099a3c, Android ab340467 to bdf17d66. Re-measure at the cut, against EAS.

## 2026-10-25 — Apple sign-in sends a nonce (GOO-1000)

- New dependency `expo-crypto` ~58.0.7 (the SDK 58 pin), in the same store build. `appleToken`
  makes a fresh raw nonce for each sheet and sends `sha256(raw)` to Apple's `signInAsync`. The raw
  value goes to `linkIdentity`, to `signInWithIdToken` (the existing-account switch) and to
  bind-session as `nonce`. Google sends none: RNGoogleSignin 16.1.5 has no nonce option, and
  bind-session ignores Google's nonce claim.
- The nonce is never logged. sessionBind's never-report list now names it, and a test checks that
  no Sentry payload carries it.
- `jest.setup.js` stands in for `expo-crypto`: a fixed raw nonce and a `sha256:` "hash" of it, so
  tests can tell which value reached each call.
- Not done yet: bind-session still accepts an Apple token with no nonce claim. Requiring one from
  this runtime on is a backend PR after the build ships (ADR 022, D3).
- Runtime: iOS `ae6f62a6…`, Android `ab340467…`. Store build only.

## 2026-10-24 — Expo SDK 58, React Native 0.88, Jest 30, version 1.0.4 (GOO-466, GOO-1079, GOO-1081)

- Every Expo package moves to its pin in expo 58.0.19's `bundledNativeModules.json`: expo ~58.0.19,
  react-native 0.88.0, React 19.3.0, Reanimated 4.7.1 with Worklets 0.13.0, Gesture Handler
  ~3.3.0, safe-area-context ~5.10.1, expo-notifications ~58.1.6. `@supabase/supabase-js` stays
  2.117.3. whisper.rn stays 0.7.4; an iOS Release build with Xcode 27.1 compiles it and the PCM
  stream on RN 0.88. #1171 (react-native-purchases 10.15.0) and #1172 (posthog-react-native
  4.81.2) are folded in. expo-router 58 no longer depends on query-string, so
  decode-uri-component is gone (GOO-986).
- `@sentry/react-native` 7.11 to 8.28 (GOO-1079). The init now states
  `attachViewHierarchy: false`, because v8's view hierarchy carries iOS accessibility identifiers
  whatever `sendDefaultPii` says. `sentryPrivacyContract.test.ts` pins it.
- Jest 29 to 30 (GOO-1081), with jest-expo ~58.0.12. `jest.resolver.js` wraps Reanimated's
  resolver and sends Gesture Handler 3's `installUIRuntimeBindings` to its `.web` no-op; the
  native one threw from a microtask and killed the worker. `jest.setup.js` points React Native
  0.88's private `AssetRegistry` at jest-expo's mock, so icon fonts load in tests. Coverage stays
  100%.
- React Native 0.88's types:
  - Refs are typed `ViewInstance`, `TextInstance` and `ScrollViewInstance`.
  - `focusAccessibilityLater` takes a `HostInstance`.
  - `AppState.currentState` is cast to `AppStateStatus` at six sites. RN now types it as
    `string | null | undefined`.
  - `tabBarUtils` takes Expo Router 58's tab bar props: `emitter` and
    `navigateToTab(routeKey)` replace `navigation`.
- The foreground notification answers are pinned by value. SDK 58 shows a notification that
  arrives while the app is open unless the handler says otherwise.
- Store build only:
  - `fingerprint.config.cjs` adds `preset: 'strict'`. SDK 58's default `balanced` ignores
    `expo.version` and `eas.json`.
  - `expo.version` is 1.0.4.
  - `android.enableMinifyInReleaseBuilds` is false, because SDK 58 turns R8 on.
  - Every `eas.json` profile pins `macos-tahoe-26.6-xcode-27.1` and
    `ubuntu-26.04-jdk-17-ndk-r27b-sdk-58`.
  - Runtime, measured locally with `ios/` and `android/` deleted: iOS `2f6132df…` to
    `d33d16c2…`, Android `1be4164e…` to `0a8bd444…`. The EAS builder calculates the same Android
    value.
- Lockfile regenerated with npm 11.11.0, with no `libc` lines removed. The SDK 58 licence texts
  are captured upstream. Ten Jest 30 tooling packages are recorded as not bundled. One of them is
  `@pkgjs/parseargs`, an optional-only dependency that the EAS builder leaves uninstalled while a
  local npm installs it. Counting it made the notices hash, and so the Android runtime, differ
  between EAS and every local run, and the build failed at "Configure expo-updates".
  `src/data/third-party-notices.json` is regenerated.

## 2026-10-23 — posthog-react-native 4.81.2, @testing-library/react-native 14.1.0, @types/node 22.20.5, store build (#1022)

- Dependabot's "other" group. `posthog-react-native` ^4.78.0 → ^4.81.2 carries `@posthog/core`
  1.55.2 → 1.59.1 and `@posthog/types` 1.412.4 → 1.416.0; the two dev bumps are
  `@testing-library/react-native` 14.0.1 → 14.1.0 and `@types/node` 22.20.4 → 22.20.5. No licence
  sweep entry is keyed to any of them. `src/data/third-party-notices.json` is regenerated: 854
  packages, 847 with text. The lockfile keeps its three `libc` selectors; npm 11.11.0 regenerates
  it byte-identical.
- **Store build, not OTA.** Stacked on #1161, so the "before" values are that entry's "after".
  The only input that moved is `bundled-license-notices`.
  - iOS `d689550ea8185f35ed6e137352e1809060eb125b` → `d4b8e5d5df61fb901132de97bea2cc3ebf5dfa7f`
  - Android `447ea97e286eae4d7319edb91d481a3ffaedc332` → `9ba20849c21e1477514dca717bb5577743c1f82b`
  - Against `origin/main` at `8197c5a2b` (iOS `2f6132df…`, Android `1be4164e…`) the two PRs
    together move only `bundled-license-notices`, `node_modules/react-native-purchases` and, on
    iOS, `rncoreAutolinkingConfig:ios`. Both wait for the next GoodParts store build.

## 2026-10-23 — react-native-purchases 10.12.2 → 10.15.0, store build (#1161)

- Dependabot's bump. Under it `@revenuecat/purchases-js-hybrid-mappings` and
  `@revenuecat/purchases-typescript-internal` move 19.10.0 → 19.12.0. Their upstream
  (`RevenueCat/purchases-hybrid-common`) ships no licence file in the tarball, so
  `scripts/licence-text-sweep.json` is re-keyed to 19.12.0 against the LICENSE at that tag; the text
  is byte-identical to the 19.10.0 one. `src/data/third-party-notices.json` is regenerated: 854
  packages, 847 with text. The lockfile also stops marking `fsevents` as dev-only, so it now appears
  under `platformSpecific` (host binary, no text), as npm 11.11.0 regenerates it too; its three
  `libc` selectors are intact.
- **Store build, not OTA.** Measured against `origin/main` at `8197c5a2b`, with `ios/` and
  `android/` absent on both sides. Three inputs moved: `bundled-license-notices`,
  `node_modules/react-native-purchases`, and on iOS `rncoreAutolinkingConfig:ios`.
  - iOS `2f6132dfd40e7cb1e0839648a31bde289a8d516a` → `d689550ea8185f35ed6e137352e1809060eb125b`
  - Android `1be4164ec62f26be66b799cbea85bc84ca2bc99b` → `447ea97e286eae4d7319edb91d481a3ffaedc332`
  - Held for the next GoodParts store build together with #1022, which stacks on this.

## 2026-10-25 — "How this part has been" on part detail (GOO-603, GOO-617)

- New `src/components/part/partMonthSummary.ts`, a pure helper:
  - It reads the appearances part detail already loads, entries only, with no Visits.
  - Below `PART_ARC_DENSITY` (GOO-615) it returns nothing. It also returns nothing when every stance
    falls in one month.
  - Otherwise there are two rows. "Lately" is the latest calendar month with a recognised stance;
    "Earlier" is the stance months before it.
  - Each row lists the distinct stance words in the order they first came. There are no counts and
    no "mostly" (GOO-377).
  - When lately holds exactly earlier's words, it says "as before".
  - An imported entry is dated by `occurredAt`, through `writtenAt`, now exported from
    `data/entryProvenance.ts`. An undated import counts toward no month.
  - One entry counts once, in its own month. Re-analysis adds `entry_parts` rows (no unique key),
    so links are grouped by `entryId`. Each entry is dated by its earliest link (the first
    analysis, minutes after the take) and takes its latest recognised stance. An August take
    re-analysed in October stays in August (Sentry finding on #1205). The vault's appearance read
    carries no `entries.created_at`; adding it would date by the entry exactly, but needs a worker
    deploy.
  - Fail closed at the load limit. When the read returned `APPEARANCE_CAP` links it may have dropped
    an entry's original link, so the card shows nothing. No current part is near 100. The exact fix
    is goodparts-izw: `entries.created_at` in the vault embed, after a worker deploy.
  - `writtenAt` reads through `timestampMs`, truncating microseconds as Postgres sends them, so
    Hermes no longer reads them as NaN and drops those appearances (Copilot finding on #1205).
    The appearance list orders by it too.
  - A year is added to the months when the summary crosses one.
- New `PartHowItHasBeen.tsx`, titled "How this part has been". It sits under the stats row and above
  the Visits and Letters, styled like the Visit rows, and renders nothing at all below the gate.
- Copy approved by Nick on 2026-10-25, for example "Earlier (Aug–Sep): blended, observing" and
  "Lately (Oct): curious, compassionate". No push yet.
- `src/` only: no migration and no fingerprint change, so it ships by OTA. goodparts-web's parts help
  article describes it.

## 2026-10-24 — One density gate for a part's history (GOO-615)

- `isPartArcEligible` (`src/components/part/partDensityGate.ts`) says whether a part has enough
  history for "How has this part been?" (GOO-603). It needs at least 5 appearances that carry a
  stance, GOO-433's `parts_ready` bar, and appearances in at least 3 distinct calendar months
  (Nick's choice, 2026-10-24). Total appearances without a stance do not count. Impossible counts
  read as not eligible, so the card hides.
- `PART_ARC_DENSITY` holds both thresholds. The stance arc on part detail (GOO-433) reads the
  same constant when it is built, so there is one gate, not two. It is separate from the
  journal-wide `INSIGHT_ELIGIBILITY` on purpose: that one gates on takes and days.
- Helper only; no screen uses it yet (GOO-617 builds the card). `src/` only, so it ships by OTA.
## 2026-10-24 — The delete review reads names from the vault (GOO-1034 PR5b)

- `entryDeleteReviewReads.ts` no longer selects `parts` or `persons` content. Names, aliases and
  whether a part has a description come from one vault read, `GET /vault/v1/review-facts`
  (worker GOO-1034 PR5a), opened from their sealed values. The description text never reaches
  the phone, only `has_description`.
- Link counts, relationship verdicts, suggestion links and the after-delete existence check stay
  as PostgREST selects of ids and flags, which hold no content.
- A failed or unavailable vault read fails the review whole, as any failed read did: no review is
  offered.
- With this, no app code selects a plaintext journal column. Merge only after the worker with
  `/review-facts` is deployed: an older worker answers 404, and the review is not offered.
- OTA: `src/` only.

## 2026-10-24 — The vault is the journal's only path (GOO-1034 PR4, encryption 13/17)

- Every journal read and write goes through the vault. The PostgREST paths beside them are gone
  from the 13 modules that chose between the two (feed, realtime, entries, imports, part
  suggestions, library, letters, insights, system map, edits, Visits, prompts, export). No build
  that carries this code reads or writes a plaintext journal column through them.
- `vault_reads` and `vault_writes` are kill switches now, not routes:
  - `vaultGet` is held to `vault_reads`, and `vaultPost` to `vault_writes`, or to `vault_reads`
    for the export, a read sent as a POST.
  - A call with its switch off, or in a build with no `EXPO_PUBLIC_VAULT_URL`, is refused before
    anything leaves the phone with `vault_unavailable [code=503]`. That is the vault's own 503
    shape, so screens show the load failure they already have, and the drain treats it as a
    network failure and keeps the take to retry. No new copy.
  - Both switches read as on before the first read, when the server leaves them out, and in a
    stored copy an older build kept. A fresh install of a build cut from this code goes to the
    vault at once. Before this, it read and wrote over PostgREST until its first switch read.
- A change notice on an entry is only a ping now; the vault read follows. `getEntryStatus` reads
  only the vault.
- Removed as dead: the direct select lists, the schema-lag fallbacks they needed, and three
  column guards in `schemaErrors.ts` (`isMissingEmbedError`, `isMissingInsightDetailColumnError`,
  `isMissingLetterColumnError`).
- Not in this PR:
  - `entryDeleteReviewReads.ts` still selects part and person names and aliases directly. The
    vault's part and person reads lack the columns it needs, so it moves after a worker PR.
  - The Realtime payload still carries the row's columns to the device, though the app ignores it.
- OTA: `src/` only, so the fingerprint does not move.

## 2026-10-24 — Each entry says where it lives (GOO-596 PR4)

- Entry detail gains **Where this entry lives** under What you said. `EntryResidencyBlock` re-reads
  `public.entry_provenance` each time the screen gains focus, and `entryResidency.ts` (pure) picks
  one approved line per artifact (`entryResidencyCopy.ts`): the transcript (stored, encrypted), the
  recording (on this phone, sent to AssemblyAI's EU processing endpoint, uploaded, handed off and
  deleted, with the times), the analysis provider and region, then "Checked {time}. Database
  backups clear within 7 days."
- Honest by construction: "deleted" only when the stored delete time and the live re-read of
  Storage agree; what cannot be established is unknown or unchecked, never gone. A route only
  the phone knows says "(recorded by this phone)". A take with no route reads "older than these
  records" only before `ROUTE_REPORTED_SINCE` (set at publish); after it, only "Recording: unknown."
- The copy names AssemblyAI's EU processing endpoint, never the provider as EU-only
  (privacyCopyClaims, GOO-666 E10); Nick approved the corrected R2, R4 and R5.
- The drain reports how a take was transcribed: `reportedRouteFor(transcriber.id)` rides
  `notifyTranscribed` → `onTranscribed` → `saveEntry` → `addEntry`, and the store calls
  `record_entry_audio_route` once the submit returns the id. A held transcript keeps the route of
  the transcriber that produced it (`heldTranscriptRoutes`). Never fails a save.
- `hasLocalRecording` adds "A copy of the recording is still on this phone." from the takes
  already in memory, linked by submittedEntryId or the server's key equality.
- Tolerates every server shape: no RPC, no session or a failed read shows the unchecked lines; a
  database before PR2 (no `audio.spoken`) reads a route-less take as unknown. A null
  `audio.in_bucket` (a legacy upload with no key to look up, PR1) reads as unknown, never as
  deleted or "no longer in our store", whatever the stored times say.
- OTA: `src/` and `app/` only, so the fingerprint does not move.

## 2026-10-24 — Decision 041 draft: two-chair dialogue spike, corpus remeasured, generation gated (GOO-624)

- `decisions/041-two-chair-dialogue-spike-gated.md`, Proposed, for Nick. It reruns the GOO-433
  density SQL. All of production: 52 parts, median 2.5 appearances, median 1 stance row, 4 months,
  4 parts ready. The largest account alone: 18 parts, median 8 appearances, median 3 stance rows,
  4 months. Production is the solo beta (Nick's own accounts), and the figures are counts only.
- 22 part pairs share three or more entries, and all 22 carry a stored relationship. GOO-562's
  "too thin" kill criterion no longer applies to the largest account.
- No transcript was generated. GOO-623's role-play and naming gate, the blind-reader gate and the
  no-content rule all block the run. GOO-562 is recorded as not run, and GOO-604 waits on two
  decisions by Nick.
- The GOO-623 safety cap is lifted: the app now carries the GOO-649 crisis resources card.
- Docs only.

## 2026-10-24 — One list decides when a merge claim is spent (goodparts-0y2)

- `mergeClaimSpentPolicy.ts` now holds the three server codes that spend a merge claim
  (`claim_not_found`, `not_anonymous`, `cannot_claim_self`). The RPC error handling
  (`classifyClaimFailure`) and the outcome mapping (`outcomeForFailure`) both read that list, and
  the `spent` and `kept` reasons are typed from it, so a code cannot be cleared by one path and
  retried by the other.
- The check for a spent outcome the notice has not recorded yet (fresh, not a repeat, not proven
  consumed) is now one helper, `newlySpentReason`, used by `decideClaimNotice` and the retry's
  notice count.
- No change in behaviour: the existing merge-claim tests pass unchanged. `src/` only, so it ships
  by OTA.

## 2026-10-23 — A take the server keeps refusing asks for a fresh grant; every gated surface waits (GOO-1020 B2)

- When the drain parks a take after three server refusals in a row (B1), it also drops the
  owner's own grant if the device still marks it recorded: the server refusing it means that mark
  is stale (the row was revoked, or its disclosure retired, since the device last read the
  ledger). The account then reads as `missing`, the pending card offers the collection switch, and
  the fresh grant goes to the ledger as a new row (`dropServerRejectedGrant`). Only the grant
  stamped when the drop ran is removed, so one given meanwhile stays, and an unrecorded grant is
  left to the outbox. It is the device-side drop the ledger reconcile already makes for a recorded
  grant the server no longer holds: no server row is touched, so the disclosure history keeps every
  row it had.
- After an anonymous merge the destination is asked once with that same switch (Nick, option b):
  B1 made a merged take need the destination's own grant while the gate is on. No grant is copied.
- The server's `collection_grant_missing` is now read as `unknown` on every other surface it
  gates, not only the drain, so a grant the server has not recorded yet is kept and retried:
  - typed and reminder-answer submits (`submitEntryWithTimeout`, reminder answers);
  - Visits (`createVisit`), journal import (`submitJournalImport`, as `consent_required`);
  - reanalysis (`retryOutcome`, the `unknown` message, not reported);
  - the onboarding seed (deferred until the next grant write, not reported).
  A refusal mapped this way tells the inline notes, as the device's own refusal does
  (`serverGrantRefusalOr`).
- No new user-facing copy: these paths reuse the existing collection switch, the `unknown`
  message and each surface's retry. Ask and part-name suggestions still show their own failure
  for an edge function's 403.

## 2026-10-23 — Uploads wait for the server to record the collection grant, when the gate is on (GOO-1020 B1)

- The app reads the server's `collection_grant_gate` kill switch, off when the server leaves it
  out or nothing has been read, like the vault switches. With it on, `collectionGrantStatus`
  needs the deciding grant to carry the ledger's `recorded` mark. An unrecorded grant is sent to
  the consent ledger (`awaitCollectionGrantRecord`: the collection grant only, never analytics)
  and read again once that send has run, once the grant lands, or after 10 s
  (`GRANT_RECORD_DEADLINE_MS`), whichever is first. The drain holds its single-flight worker while
  it waits, so a stalled ledger request or a stalled analytics send queued ahead can no longer hold
  the worker or a Discard. If the grant is still unrecorded, the status is `unknown`, which every
  caller keeps and retries. With the switch off, as seeded, nothing waits, as before (decision 003).
- The server's own refusal is read the same way.
  - An admit RPC's `collection_grant_missing` reaches the drain as `unknown`: the take is
    deferred with its transcript kept, woken to retry (the gate resends the grant first), never
    failed or reported.
  - The `transcribe` function's 403 `collection_grant_missing` is `unknown`. Its 403
    `processing_withdrawn` is `missing`, which parks the take for the person.
- A take the server refuses three times in a row (`MAX_NETWORK_ATTEMPTS`) is parked for the
  person instead of retried again: the device reads its grant as fine, so the drain's wake budget
  never ran out and the take looped. Counted per take in memory (`ServerGrantRefusalError`, which
  the transcribe 403 and a mapped admit refusal both are). The count clears only when the take is
  resolved or parked: never on another failure in between, and never when the drain's own grant
  check succeeds, which refills only the unreadable-authority wake budget. Covers the transcribe,
  save and audio-first admit paths.
- A take the gate defers on `unknown` because the grant is not recorded yet is not in
  `consentWaiting`, and its wake budget is spent after two waits (5 s, 20 s). The drain's consent
  listener now also runs `retryTakesOnRecordedGrant`: the first consent write that shows the live
  account's grant recorded wakes the drain, which retries the deferred takes at once. A later write
  that leaves it recorded wakes nothing more.
- `captureSubmitFailure` skips `collection_grant_missing` as it skips trial and session rejections,
  so the save's refusal no longer reaches Sentry before the drain keeps the take.
- With the switch on, a take a merge re-owned no longer counts the merged-from account's grant,
  because the server never admits a carried one: only the destination's own grant does, so the take
  is `missing` and the destination is asked (Nick, option b). With the switch off it counts, as before.
- No new user-facing copy: these paths show the existing `unknown` message and the drain's
  existing waiting states.

## 2026-10-22 — An all-empty Postgrest error says so (goodparts-ao0, goodparts-5z5)

- postgrest-js wraps a response body it cannot parse as JSON as `{ message: body }`, so an empty
  body from a proxy or a dropped connection arrived with message, code, details and hint all
  empty, and `fromPostgrestError` made `new Error('')` of it. React Native's promise polyfill and
  Sentry then showed "No error message" (GOODPARTS-ANDROID-J from `activeProcessingWithdrawals`,
  -K from `loadMentions`), with nothing about the cause.
- `fromPostgrestError` now answers that case with the fixed `empty Postgrest error`, plus
  `[status=N]` when the caller passes the HTTP status supabase-js returns beside the error (0 for
  a thrown fetch). The two Sentry call sites pass it. An error that says anything keeps the
  `[code=...]` format unchanged, and `withoutPostgrestDetail` strips the new key as it does the
  others, so every rejection-code reader is as before.

## 2026-10-22 — A one-free-entry-left line and a close-of-trial line (GOO-1151)

- `useRecording()` now carries `trialMoment` from the record gate's own inputs. The paywall
  switch is held as state there, so the notices follow it when it flips.
- `services/trialNotices.ts` decides when each line is due and keeps a shown flag per account
  under `goodparts:trial-notice:<kind>:<uid>`. An unreadable flag reads as shown, so a line never
  repeats. `hooks/useTrialNotice.ts` marks a notice shown the moment it first shows, and holds it
  for that showing until dismissed or the account changes.
- Deleting the account removes its notice flags (`clearTrialNotices`, beside the onboarding
  progress in `supabase/accountDeletion.ts`), so nothing is left under a dead uid.
- Home shows `TrialOneLeftNotice` under the greeting at `one_left`. The entry screen shows the
  close-of-trial line under the analysis on the newest entry once it is enriched at `exhausted`.
  Its link opens the upgrade screen as `trial_gate`.
- The strings sit with the reveal's in `components/paywall/trialRevealCopy.ts`. Strings approved
  by Nick, 2026-10-22. No notification, widget or analytics change.
- OTA-safe: JavaScript only, no package or native change.

## 2026-10-22 — The upgrade screen leads with the user's parts when the trial ends (GOO-1150)

- `PaywallView` takes an optional `reveal`. `paywallRevealBlock` shows it only for `trial_gate`
  and an eligible reveal: "You've met …" with up to three part names, the open question under a
  lead line, and the stays-readable line while `STAYS_READABLE_AFTER_TRIAL` holds. It reads as one
  group for VoiceOver and TalkBack, before the offer, and holds nothing to tap. Generic, absent or
  non-trial openings render today's screen, with no empty slot.
- `RecordingProvider` builds the reveal from the store's parts, the trial inputs it already holds
  and `services/openQuestion.ts`. It reads parts only while a trial-ending sheet shows. The system
  hint is always false: edges are fetched per screen and the reveal makes no network call.
- `services/openQuestion.ts` holds the open question in memory. `useHomePromptOptions` sets it
  beside the widget update, for screens outside the options' provider, and only from a card
  about a part (`openQuestionFor`): a card about a person, or with no target, sets none, so the
  reveal never shows a third-party name.
  It is a small external store (`subscribeOpenQuestion`, which notifies only on a change), and
  `RecordingProvider` reads it with `useSyncExternalStore` while a trial-ending sheet shows, so a
  question home publishes, changes or clears after the sheet opens is followed.
- Every new string is in `components/paywall/trialRevealCopy.ts`. Strings approved by Nick,
  2026-10-22. `paywall_viewed` and its sources are unchanged.
- OTA-safe: JavaScript only, no package or native change.

## 2026-10-22 — The trial reveal model (GOO-1149)

- `services/trialReveal.ts` turns what the app already holds into the reveal for the trial-ending
  screens: up to three part names from the store, most recently seen first, trimmed, with blank
  names and case-insensitive repeats dropped; the open question home shows; whether a system
  edge is visible; and the trial moment, from the record gate's inputs (an unread count, a
  subscriber or the `paywall` switch off is `none`).
  No named part means `generic`: today's screen.
- `STAYS_READABLE_AFTER_TRIAL` is true, pinned by `backend/supabase/tests/trial_exhausted_reads_test.sql`.
- Onboarding's `first_part` answer is not a source: it is an archetype label for seeding prompts,
  not a part the user has met. People are never named.
- No analytics, no network, no storage. Nothing renders it yet (GOO-1150, GOO-1151).
- OTA-safe: JavaScript only, no package or native change.

## 2026-10-22 — The vault's account pin answer reads as session_mismatch (GOO-1168)

- The vault now refuses a POST whose expected-caller header names another account than its token
  with 409 `account_mismatch`. `vaultClient` rethrows that as `session_mismatch` (28000), the
  error the phone's own pin and the PostgREST path raise, so a queued take or a delayed edit is
  kept for its account and not reported, as before.
- `vaultPost` already sent the header on every write, set to the uid it holds to the write's
  expected account. The vault catches what the phone cannot: a session that changed between the
  uid read and the token read.
- OTA-safe: JavaScript only, no package or native change.

## 2026-10-21 — The journal's writes go through the vault, behind `vault_writes` (GOO-1034 PR3)

- `vaultWritesOn()` is the vault URL plus the `vault_writes` kill switch, apart from `vault_reads`.
  When it is on, `submitEntry`, `submitAudioEntry`, `createVisit`, `resolvePrompt`,
  `confirmPartSuggestion`, `importJournalEntries`, the renames, merges, deletes, the merge undo
  and `updatePersonRelationship` post the RPC's arguments to the vault route instead of calling
  the RPC. Off, every call is as before; `vaultWrites.test.ts` holds that each write calls its RPC
  and posts nothing to the vault.
- `vaultPost` takes the write's expected account and refuses with `session_mismatch` (28000)
  before the request when the session is another account's: the vault forwards its own caller to
  the RPCs, so the GOO-557 pin is checked on the phone on this path.
- The vault answers a refusal with its HTTP status as the code (`subject_not_owned [code=403]`),
  where PostgREST gives the SQLSTATE (`[code=42501]`). `shouldRecoverMergedSubject` was the one
  refusal reader that compared the code, so it now accepts 403 beside 42501. Every other reader
  strips the code (`withoutPostgrestDetail`) or compares the message alone.
- `src/` only, so an OTA; no new user-visible strings.

## 2026-10-21 — The no-response recovery reaches a launch with no session, and a request in the same millisecond counts (GOO-1160 follow-up)

- The foreground retry now runs after a no-response bootstrap even when that bootstrap had no
  uid yet, because a sign-up or launch token refresh stalled. `initialize()` establishes the
  session. The decision moved from `app/_layout.tsx` into `src/services/journalForegroundRetry.ts`,
  so it is tested.
- `supabaseReachability` orders requests and responses with one counter instead of `Date.now()`.
  Previously a request sent in the same millisecond as the response before it never counted,
  however long it hung. Timestamps now serve only the 5 s minimum wait.

## 2026-10-21 — A launch that sends requests and hears nothing back says so (GOO-1160, GOO-1162)

- One launch from a Russian network timed out both its bootstrap and its session bind, although
  Supabase answered all ten of its reads in under half a second: the answers never arrived.
  Russian ISPs have throttled Cloudflare-fronted hosts since June 2025, and supabase.co is one. No
  deadline fixes that, so the deadlines stay as they are.
- `src/services/supabaseReachability.ts` counts every request the supabase client makes, through
  its `global.fetch`. "Requests sent, no response" means something is waiting and nothing has
  answered since the oldest waiting request went out. A slow network keeps answering, and an
  offline one fails fast, so neither reads that way.
- A bootstrap that reaches its deadline that way is tagged
  `network_reachability: requests_sent_no_response` and fingerprinted
  `supabase-unreachable` (`src/store/bootstrapFailure.ts`). A bind deadline that sees it first
  reports under the same fingerprint. One that lands after the bootstrap already reported it is a
  breadcrumb, so one cause makes one issue.
- After two such bootstraps in a row, Home and History say "We can't reach GoodParts right now.
  Your network may be blocking it. Tap to try again." in place of "Couldn't reach your journal".
  It says "may" because a server holding requests open looks the same from the phone. The tap
  still retries. A journal load that lands, or a bootstrap that fails any other way, starts the
  count over.
- A request only counts once it has waited 5 s with nothing answered since it was sent. So
  requests sent just before a deadline do not count on their own, and a socket that hung before a
  later answer does not hide a later blackout. A bind deadline is quieted only while requests are
  still going unanswered, so an old verdict never hides a bind failure with another cause.
- After a no-response bootstrap, the return-to-foreground retry goes through `initialize()`, whose
  15 s deadline brings the error and its tap back. `loadAll()` has no deadline, and on a
  connection that answers nothing it held "Gathering your journal…" with no tap.
- OTA-safe: JavaScript only, no package or native change.

## 2026-10-20 — The journal's reads go through the vault, behind `vault_reads` (GOO-1034 PR2)

- `src/vault/vaultClient.ts` is the app's door to the worker's vault routes under
  `EXPO_PUBLIC_VAULT_URL`: on only with the URL set and the `vault_reads` kill switch on, the
  session's own JWT and the expected-caller header on every call, refusals rethrown in the app's
  PostgREST error shape, a 404 read as the direct read's "nothing".
- The feed, one entry, insights, prompts, letters, Visits, the system map's edges, the undoable
  merge, the export, the import's run and suggestions, and the library's reads each take the vault
  when it is on and read PostgREST as before when it is off. Sealed-only values come back opened;
  list limits are clamped to the vault's page of 100.
- `vault_reads` and `vault_writes` join the kill-switch keys. A key the server leaves out, an
  older server, or a stored copy without it reads as off, the opposite of the feature switches.
- A realtime entry notice refetches the row through the vault while it is on, since the payload's
  plaintext columns are null for a sealed-only value.
- `src/` only, so an OTA; no new user-visible strings.

## 2026-10-21 — Extract entry analysis sections

- Moved the feel, reflection, parts, and people/places rendering from the entry route into
  `EntryAnalysisSections`. The route still supplies the same data and navigation callbacks, while
  the new component owns the analysis section markup and styles.

## 2026-10-21 — Separate analytics intent persistence from consent transitions

- The on-device analytics-consent outbox keeps the versioned storage codec (types, validation,
  parsing, serialization) in `analyticsIntentCodec.ts`; `analyticsIntentState.ts` now focuses on
  consent-state transitions and re-exports the existing API. Storage format and behavior are
  unchanged.
- `npm run test:ci` passes all 9,880 tests at the 100% coverage thresholds; `npm run typecheck`
  passes.

## 2026-10-19 — Keep recording finalization data together

- Give a detached take a named shape and pass it intact to the shared save path for manual and
  automatic stops. The call sites no longer repeat the same positional metadata mapping.

## 2026-10-18 — Separate push-token sync from notification scheduling

- Move token permission requests, server registration and the last-successful-registration read into
  `pushTokenSync.ts`; keep `notifications.ts` as the existing export path for current callers.
- Add direct runtime tests for registration decisions and failure handling without changing launch,
  onboarding or reminder behavior.

## 2026-10-18 — Undoing a merge names its account (GOO-1134)

- `undoMerge` sends the expected-caller header, as `mergeParts` and `mergePersons` do, so
  `undo_merge`'s existing `assert_expected_caller` refuses it with `session_mismatch` when the
  session moved to another account. The store reloads only for the session that started the undo.

## 2026-10-18 — Separate cloud consent lifecycle from engine preference

- Move per-account consent grant updates into `cloudConsentState.ts`; keep preference parsing,
  storage compatibility and engine selection in `transcriptionPreferenceState.ts`.
- Re-export the existing consent API from the preference module so current callers keep working.
  The state tests exercise the extracted grant module directly.

## 2026-10-18 — Separate Sentry field policy from scrub traversal

- Move the content-key and sensitive-parameter denylists and key normalization into
  `sentryScrubPolicy.ts`. `sentryScrub.ts` keeps its existing public exports and behavior.
- Keep the worker, BecomingOne, and Simple Rituals policy copies byte-identical to the GoodParts
  authority; their parity tests now check the extracted module.

## 2026-10-17 — Separate server prompt option assembly

- Move server-prompt option mapping and record-answerable/pending-take filters into `promptOptions.ts`, apart from local prompt generation and daily ranking. Keep `promptGenerator.ts` re-exporting the existing API so current callers keep working.
- Existing prompt behavior tests now exercise the extracted module directly.

# Changelog

## Refactor — Isolate abort deadlines from auth orchestration

Moved the shared abortable deadline helper and its timeout error from `supabase/auth.ts` into
`services/abortDeadline.ts`. Merge-claim and session-read callers keep the same timeout, abort, and
error behavior; focused tests now exercise the helper directly.

## 2026-10-17 — The Cloud Run relay is gone from the app's docs (GOO-947)

- The Cloud Run service `goodparts-worker`, a request-only webhook relay since the GOO-945 cutover,
  is deleted, with its service account, its worker secrets and its image repository.
- `docs/rollback-runbook.md`: nothing on Cloud Run can roll the worker back; redeploy the previous
  ECR image instead, and never redeploy to Cloud Run.
- Decisions 003, 004, 007 and 015 and `CLAUDE.md` describe the relay as deleted. RevenueCat posts
  to `https://worker.goodparts.ai/webhooks/revenuecat` directly. No decision changes and no app
  code changes.

## 2026-10-16 — Answer the app's question from the reminder (GOO-585)

- Nick's option A (2026-10-16): on the device only. Reminders & rhythms gains a **Question** card
  with **Show the question in reminders**, off by default. On, the next reminder shows home's lead
  question and offers **Answer**, a typed reply saved as a text entry on that question without
  opening the app; every later reminder is the plain one. With App lock on, no question shows and
  no answer is offered (a failed lock read counts as on). Off, the reminders are the weekly ones
  they were. Every new string waits on Nick's review.
- The question never leaves the phone: it is a local notification. `questionReminder.ts` (pure)
  keeps the weekly repeating reminders and dates only the next one, which carries the question;
  that weekday's later reminders are dated for half a year, so reminders never stop when the app is
  not opened. Rebuilt on every return to the foreground, a change of question, account or App lock
  (`useReminderQuestions`, mounted under the home options provider). The question shown last is
  never asked again on the next reminder.
- The answer is journal content and passes the same gates as a take: the device's collection grant
  (`requireCollectionGrant`) before anything is sent, then the server's (processing withdrawal,
  trial and quota). It is sent under the account it was typed in, with the notification's id as
  `p_client_key`, so a double submit, a relaunch or a retry makes exactly one entry, and the prompt
  retires as it does in the app. The reminder carries the account its question was drawn for; an
  answer is saved into that account or dropped, never into another. It is kept on the device before
  it is sent, so a killed send loses nothing, and retried on launch and every return to the
  foreground (`reminderAnswer.ts`); dropped once sent, after a week, or for another account.
- An account change (sign out, deletion, another account) reschedules the question reminders as
  plain ones, takes any question off the Lock Screen and clears the kept answers and question record
  (`clearReminderAccountState`).
- Android's not-running task reads the answer from the raw bundle, whose data is the JSON string
  `dataString`.
- Review fixes (#1085): a plan that only stands in (a cold launch before the account is read, the
  app lock on) leaves the last-asked record alone; turning the app lock on also takes any delivered
  question down (`reminderScheduler.ts`, testable apart from expo-notifications); an account change
  missed while the hook was unmounted is found against the account noted on the device
  (`reminderAccountWatch.ts`); every change to the kept answers runs one after another, a retry
  never brings back an answer a sign-out cleared, and one that could be neither sent nor stored
  keeps its notification response for the next launch; a retry that saves refreshes the journal.
- On iOS the Answer action opens the app (`opensAppToForeground: true`); Android still saves in
  place through its task. expo-notifications 57 documents that a non-foregrounding action does not
  reach the JS listeners when the app is killed, and its iOS emitter completes the system handler
  as soon as it emits, so a background launch may be suspended before the answer is read or sent.
  The account help page says so (its date moves to 2026-10-17).
- The next reminder is looked for over calendar days only: the week the clocks fall back is longer
  than seven days of milliseconds, and a Sunday-only reminder rescheduled just after its time found
  no slot and scheduled nothing. A plan with no slot now keeps the weekly reminders, so a
  reschedule never leaves nothing scheduled.
- The category registers at run time (`setNotificationCategoryAsync`), the iOS response listener
  is at module scope, and Android's not-running case goes to a registered task (expo-task-manager,
  already in the build). No app.json, native or package change: OTA-safe.

## 2026-10-16 — Ago: home echoes a past entry on its anniversary (GOO-766)

- Home shows one "Ago" card when a finished entry was written a month, three months or a year ago,
  on the day or earlier the same week: "A year ago today" (or "this week"), the entry's title
  (else its summary, else "Untitled entry") and, when a part was detected in it, "The driver was
  part of it." A tap opens the entry itself; × dismisses it. Nothing shows when no entry has an
  anniversary. Nick approved the copy as written (2026-10-16).
- Decision 018: the card carries no count. The spec's "Since then: 14 takes with them" is a
  count, so it is left out; the copy says only when the entry was written and who was in it.
- `components/journal/ago/agoEcho.ts` (pure, 100% covered): the calendar matcher, in the device's
  local calendar, with month-end clamping (Jan 31 + 1 month = Feb 28) and imports dated by when
  they were written (GOO-620). It skips unfinished, failed and deleting entries, and picks today
  over earlier this week, then the longer span, then the later entry. `agoCopy.ts` holds the words.
- The feed pages newest-first, so an entry a month or a year old is rarely loaded.
  `loadEntriesWrittenIn` (supabase/journalEntryFeed.ts) reads finished entries written inside each
  span's range, one read per span (at most 20 rows each), with the feed's columns and fallbacks.
  Each branch of its filter names its source: a take by `created_at`, an import by `occurred_at`.
  An import's `created_at` is its admission, so without that one bulk import admitted inside a
  range filled the limit with rows the matcher dropped, and the take there was never read.
- `hooks/useAgoEcho.ts`: a read per account per local day (the prompt cards' day, now exposed as
  `HomePromptOptions.localDay`), and again at each applied journal load (`loadsApplied`), which
  follows an entry delete and a part rename, merge or delete: a deleted entry or a renamed part
  does not stay on the card until midnight. A dismissed or opened card stays gone for the day and
  is not replaced by the next match: one echo per visit. `services/agoDismissal.ts` saves its entry
  id and the local day on the device (`goodparts:ago-dismissed`), so a relaunch the same day does
  not bring it back (Nick). A failed read goes to Sentry and the card keeps what it had. A late read
  for a previous account, day or load is dropped.
- Placement: under the greeting, where the completion card sits, and only while no completion card
  shows, so home holds one such card at a time. It wears the completion card's styles.
- No analytics event, no server change, no new pipeline stage. OTA-safe: src-only, no package.json
  or lockfile change.

## 2026-10-16 — Security notice push data is named and left unrouted (GOO-920)

- `notificationConstants.ts` adds `SECURITY_NOTICE_PUSH_KIND` ('security_notice'), the data the
  worker's security notice push carries. New tests pin that no tap route reads it
  (`entryPushTap`, `entryNotificationId`, `pluckEntryUpdateData`), so a tap opens the app and
  useSecurityNotice shows the banner on the return to the foreground. The foreground handler shows
  it like a reminder. OTA-safe (`src/` only).
- With the app already open, no return to the foreground follows the push, so useSecurityNotice
  now also reads the notice when the push arrives or is tapped (`isSecurityNoticePush`). It never
  routes anywhere.

## 2026-10-15 — Person merge prompts ask Same person / Different people (GOO-1063)

- A person pair's buttons now ask the question instead of naming the operation: "Same person" and
  "Different people" replace "Merge" and "Keep separate" on the Needs you "Same person?" card and
  on the Mentions tab banner (Nick approved). Their accessible names follow and still start with
  the visible label: "Same person: Sam and Riley", "Different people: Sam and Riley. You won't be
  asked again."
- The calls are unchanged: Same person still confirms, then runs merge_persons and answers the
  prompt; Different people dismisses it for good. The confirm dialog's copy is unchanged.
- The Needs you footnote now reads: "Different people", "Keep separate" and "Keep this name" are
  final. You won't be asked again. After a person dismissal a screen reader hears "Marked as
  different people"; a part dismissal still says "Kept separate". Each surface's merge options carry
  their own dismissal announcement (`dismissedAnnouncement`).
- Part pairs keep "Merge" and "Keep separate". No goodparts-web help article quotes the person
  buttons. src-only: fingerprint unchanged.

## 2026-10-15 — The question widget gets a design, and is on by default (GOO-1118)

- The widget was two lines of centred system text on white. Each state now has a designed layout
  in the app's tokens: a "TODAY'S QUESTION" eyebrow in accentText, the question in the system
  serif (New York; the DM faces load only inside the app), leading-aligned, on the app's canvas
  in light and dark. Small fits the question in four lines with a mic glyph. Medium fits three at
  a larger size, with a filled mic button. Tinted and clear Home Screens and StandBy get one
  hierarchical tone and no filled shapes, and the mic glyph takes the accent.
- Medium has two targets: the question opens its prompt to read; the mic opens it recording.
  Small still records on tap.
- The turned-off state says "A gentle question, ready when you are." and "Turn it on in
  Settings", and opens the widget setting. Nick saw the old off line ("Open GoodParts to see your
  question.") with no way to tell why. Waiting adds "Open GoodParts"; locked shows a lock and
  "1 question waiting", with no target.
- On by default (Nick, 2026-10-15): only a preference never set takes it, the default is never
  stored, an explicit off stays off, and an unreadable preference stays off. App lock still shows
  the locked placeholder. Decision 034 is amended.
- The layout must not read anything outside its own function: the extension evaluates its source
  alone. curiosityWidgetLayout.test.ts runs the compiled source against stand-ins for the
  extension's globals, for each state and size, so an outside reference fails there.
- Review on #1061: the service no longer publishes before the stored preference is read, except
  app lock's clear, so a cold launch cannot flash the off state on a widget that is on. The read
  link carries `?from=widget`, and the prompt screen waits for prompt data for it as it does for
  `record=1`, so a cold tap shows the question the widget showed, without recording.
- New props are optional and the old three keep their meaning, so the layout and timeline from
  different bundles still draw. src-only: fingerprint 2f6132df unchanged.

## 2026-10-15 — Onboarding names the question you picked

- The last onboarding step's line and the explanation under its cards said "today's question",
  but any of the three cards can be chosen (GOO-1109). Both now say "the question you picked"
  (Nick approved 2026-10-15). The card labels ("Today's question", "Another starter question")
  and the widget name are unchanged; they describe the card, not the choice.
- No goodparts-web help article quotes either line. src-only: fingerprint unchanged.

## 2026-10-15 — Separate first-day and rotating seed picks

Split seed rotation's first daily question and later set rotation into named helpers. The picked
questions, ids, and persisted history are unchanged; existing seed-rotation tests cover both paths.

## 2026-10-15 — Deeper onboarding seed questions (GOO-1115)

- The seed questions are Nick's approved 82-question pool, word for word (`seedQuestionPool.ts`):
  eight per archetype (Someone else included), eight per focus, ten general. The old first-part
  seed put the archetype into "What is X trying to protect you from?", naming a part before
  extraction. No new question names one; a test holds every question to that.
- Ids are append-only: `seed:arch:<slug>:<i>`, `seed:focus:<key>:<i>`, `general:<i>`. A first
  question saved by 1.0.2 or 1.0.3 still opens one (`findPromptById`): `seed:part` opens the
  archetype set's first question, `seed:focus:<i>` the same place in the focus set, and
  `general:0..3` are still general ids, now with the new wording. `DEFAULT_DAILY_PROMPT` is
  general 0.
- Onboarding's three cards come one per slot, archetype, focus (general without one) and general,
  each from the first 4 of its set, by day. Before, about 56% of days showed the same generic
  first card whatever the answers. "Felt bigger than the moment" is never on that screen.
- Home's daily question, until a part or person is named: onboarding's first card on the first
  day, unless another card was chosen (that pin still holds until the first take). After that the
  set turns by day and the question is one not yet shown in it, from a history of ids kept on the
  device (`goodparts:seed-question-history`). A set starts over once all of it has been shown.
  Nothing is recorded until that history has been read, and Home's options are not ready before.
  A history storage cannot read is never written over. A chosen first question is recorded like
  any day's question, so it holds the rest of the day the first take spends it, does not come back
  before its set runs out, and the next day rotates instead of opening on a starter card.
- A profile with neither answer (what the device reads before onboarding saves one) is no seed,
  as before, so it never gets the Someone else set. All ten general questions apply only before
  a part or person is named; after that the tail stays at general:0..3, so the daily pick names
  one of the user's own parts or people as often as it did with the old four.
- The "today's question" sub-copy is unchanged. The server seed prompt is a separate PR.
  src-only: fingerprint unchanged.

## 2026-10-15 — GoodParts 1.0.3: the reworked onboarding ships in the store binary (GOO-1114)

- New installs run the onboarding embedded in the binary. An OTA downloads on first launch but
  applies only on the next cold start (`otaUpdates.ts` never reloads mid-session), so the consent
  cards (GOO-1102), the app-lock fixes (GOO-1108), the selectable first question (GOO-1109) and
  the question screen's Back (GOO-1113) reached a new user only after onboarding and a restart.
- `app.json` version 1.0.2 -> 1.0.3, because iOS 1.0.2 (105) is already approved. The version is
  a fingerprint input, so the runtime moves: iOS `f8fd906e…` -> `2f6132df…`. Once this merges,
  OTAs reach 1.0.3 builds only; 1.0.2 installs keep their last update until the store update.

## 2026-10-15 — The delete dialog names only GoodParts and Simple Rituals (GOO-1100)

- The signed-in dialog's opening is now Nick's approved wording (2026-10-15): it names GoodParts and
  Simple Rituals, and says data Simple Rituals keeps in its own storage is not affected. It no longer
  names BecomingOne or Shanks Awareness Training, which are anonymous-only (BOI-42, SAT-139) and so
  never share a GoodParts account. Everything from "Backup copies are erased within six months." on
  is unchanged, and so is the signed-out dialog.
- `src/data/account-deletion-scope.json` is regenerated: both apps are marked `inGoodPartsDialog:
  false`, and BecomingOne `keepsDataOnDeviceOnly`. The copy test names only the apps the dialog
  should name and fails if it names one marked false. src-only: fingerprint unchanged.

## 2026-10-15 — Back works on a question screen with nothing under it (GOO-1113)

- Onboarding's **Start with this question** finishes with `router.replace('/prompt/daily')`, so the
  question screen was alone in the stack and its Back called `router.back()`, which did nothing. A
  widget or link opening a prompt on a cold start had the same dead Back. Back now goes back when
  there is a screen to go back to and otherwise opens the journal, as import, self-finding and
  letter already do. src-only: fingerprint unchanged.

## 2026-10-15 — Onboarding's three first questions are selectable (GOO-1109)

- `OnboardingFirstRecording`'s question cards were plain views, and **Start with this question**
  always opened today's question. They are now a radio group (`accessibilityRole="radio"`,
  `accessibilityState={{ checked }}`, as `OnboardingChoice`, the shared check and accent border), with
  today's question selected by default.
- `onboardingPreviewPrompts` returns each starter question's generated-prompt id with its text.
  `startFirstPrompt(questionId)` saves the id in the onboarding profile (`firstQuestionId`), and
  `firstQuestionChoice` pins it as Home's daily pick until the first take, so `/prompt/daily` opens
  the chosen question. A chosen id no longer in the pool leaves the day's own pick. No analytics
  added. src-only: fingerprint unchanged.
- The app-wide prompt options take each saved profile from `subscribeOnboardingProfile`'s payload
  instead of re-reading it. The re-read queued behind the completion write, so `/prompt/daily`
  could freeze the pre-choice pick; the payload lands before navigation. Once a first take is
  known, `clearFirstQuestionChoice` drops `firstQuestionId` from the stored profile, so a cold
  launch before the takes load does not show the onboarding question again.
- Profile writes that change one field go through `updateOnboardingProfile`, which runs one update
  at a time on the latest stored profile. The clear and the seed's ownership claim and `seededAt`
  stamp each change only their own field, so a seed stamp interleaved with the clear keeps both, and
  a profile another account claimed meanwhile is neither seeded nor stamped. The step's three
  questions are built once when it opens and the choice is held by id, so a step left open across
  local midnight still starts the question that was tapped.

## 2026-10-15 — Sentry tags Google Play pre-launch devices (GOO-1112)

- `testLabDevice.ts` reads Build.FINGERPRINT, MODEL and BRAND from `Platform.constants`, and
  `Sentry.setTags` after init adds `test_lab` and `test_lab_signal` for the pre-launch robot's
  emulated OnePlus 8 Pro or a generic `sdk_gphone` emulator. Set after init, because the privacy
  contract keeps the initial scope empty (GOO-1016). That contract now allows this one tag call,
  with its argument pinned to the device-only expression. OTA-safe: fingerprint unchanged.

## 2026-10-14 — The curiosity widget publishes again (GOO-1110)

- Every widget publish failed (GOODPARTS-IOS-1Z, `Exception in HostFunction: <unknown>`):
  `curiosityWidgetTimeline` sent `targetUrl: null`, which reaches expo-widgets as `NSNull`. The
  timeline is stored in the app group's UserDefaults, which takes property-list values only, so
  the write raised an Objective-C exception. The widget never got a timeline, so it never showed a
  question, nor the locked placeholder.
- The timeline now carries `CuriosityWidgetProps`, with `targetUrl` left out instead of null
  (`curiosityWidgetProps`). Tests pin that no entry holds a null or undefined. OTA-safe:
  fingerprint unchanged.

## 2026-10-14 — App lock reports what it did, and never ejects anyone from onboarding (GOO-1108)

- `setAppLockEnabled` resolves once `goodparts:applock` is written. A curiosity widget republish
  that fails goes to Sentry (`flow: appLock`, `step: widget`) instead of failing the enable, which
  had left onboarding saying "Couldn't turn this on" with the lock on. `enableAppLockWithBiometrics`
  reports its own errors (`step: enable`). Why the widget publish throws is unverified (decision 040).
- AppLockGate does not lock behind the app's own permission dialog (`permissionPromptState`, moved
  out of onboardingMetrics, wrapping only the dialog call, open for 60 seconds at most). The Face ID
  prompt reports `inactive` and used to lock the app. An absence over 30 seconds, an unreadable
  preference, or on iOS a real `background` during the dialog still locks on return.
- AppLockGate follows each preference write (`onAppLockChange`), so the first Home after turning the
  lock on locks.
- Onboarding keeps its step (by key) and answers on the device (`onboardingProgress`) and resumes
  there on a remount. Cleared on completion and on account deletion.
- The root Stack lists `index` first, so the remount after an unlock checks onboarding instead of
  opening the journal. The launch splash is held once per process (`takeLaunchSplashMs`).
- Decision 040. OTA-safe: fingerprint unchanged.

## 2026-10-14 — Consent cards after Welcome, equal answers, onboarding step events (GOO-1102)

- Onboarding is nine steps (`ONBOARDING_STEP_KEYS`): Welcome, then two consent cards
  (`OnboardingCollectionConsent`, `OnboardingAnalyticsConsent`) in place of the one card of two
  toggles that came fourth (`OnboardingConsent`, removed). Each card has Allow and Not now in one
  style (`ConsentChoiceButtons`, shared with `AnalyticsConsentChoice`), with nothing preselected.
  Skip shows only after the cards (`canSkip`).
- Five PostHog events: `onboarding_step_viewed`, `onboarding_step_completed`, `onboarding_skipped`,
  `onboarding_permission_result`, `onboarding_exited` (`onboardingMetrics.ts`), each through the
  consent gate, with step keys and permission enums only.
- Analytics disclosure 2026-10-14 names them. The gate counts only a grant of it
  (`gatedAnalyticsVersions`), and `AnalyticsClaimPrompt` asks an account with an earlier grant once
  more (`analyticsRegrantAskDue`).
- Review fixes: Not now on the analytics card revokes any grant that may be in force
  (`declineAnalyticsConsent`), so a grant the card read late, an earlier text's or a claim's never
  outlives it and no ask follows onboarding. Both cards offer no answer until their read resolves,
  and follow later answers (`onAnalyticsConsentChange`, `onAnalyticsLedgerApplied`,
  `onTranscriptionPreferenceLanded`); the cloud card's Not now holds a grant it finds on a fresh
  read. An unsent grant of an earlier text is dropped, never resent (`withoutOutdatedAnalyticsGrants`).
  A live earlier grant beside an older revoked row reads `none`, so it is asked again.
  A grant or a decline that cannot be stored keeps the analytics card with a Retry. Outdated grants are
  dropped before an unbound grant is bound, so a new Allow is not lost to an old grant. Two taps
  before a re-render move one step (`advance`, `goBack`), so Begin cannot skip the cloud card.
  `onboarding_exited` is not sent while the permissions step's own prompt is open
  (`duringPermissionPrompt`): Android pauses the activity for the system dialog, which AppState
  reports as `background`.
- Decision 039 amends 034. `docs/metrics/README.md` and the onboarding intent follow. OTA-safe:
  fingerprint unchanged.

## 2026-10-13 — Delete and export copy: Shanks keeps practice data on the phone (SAT-135)

- The signed-in delete dialog no longer claims Shanks Awareness Training reflections and
  meditation history go with the account; it says Shanks keeps them only on the phone. The export
  list item is now "BecomingOne and Simple Rituals history". `src/` only, so OTA-safe.

## 2026-10-13 — GoodParts 1.0.2: store build carrying GOO-1077, GOO-1082 and GOO-1080

- `expo.version` 1.0.2 for the store build that ships the Expo 57 patch refresh and react-native-purchases 10.12.2 (GOO-1077), the lockfile security fixes (GOO-1076), the firebase uninstall (GOO-1082) and supabase-js 2.117.3 (GOO-1080). Build numbers come from EAS (`appVersionSource: remote`, `autoIncrement`).
- Store build, not OTA: the version and those dependency changes all move the runtime fingerprint.

## 2026-10-12 — @supabase/supabase-js 2.116.0 → 2.117.3 (GOO-1080)

- Exact pin and lockfile move to 2.117.3 with the other 23 homes; `third-party-notices.json` is
  regenerated. **Store build, not OTA:** the bundled licence notices hash every lockfile record.
  iOS `cbff982077f12cd695c440ec2826bd641ac0c072` → `f56b2bcd1d174944e64a635775f576c000f7fce2`,
  Android `8b379f7c250ac3e3a1f105e79cd2a6cba68aa001` → `18119adda9e23c12dac67e4cd9f69b1d58b98a9c`.
  The "before" values are the firebase uninstall's (entry below); all three ship in one store
  build. The only input that moved is `bundled-license-notices`.
- `transcribe` still uploads the WAV unchanged: an `ArrayBuffer` body with an explicit
  `content-type` takes 2.117.3's caller-header branch. Details in the root changelog.

## 2026-10-12 — firebase uninstalled from GoodParts, store build (GOO-1082)

- Nothing imports the firebase SDK since the Firestore fallback went (entry below), so
  `npm uninstall firebase` removes it and the 65 packages under it. The lockfile change is
  deletions only. The Jest config no longer transforms `firebase` or `@firebase/*` and no longer
  excludes the deleted `src/firebase/config.ts` from coverage.
- `scripts/licence-text-sweep.json` drops the 45 firebase package texts and the firebase-js-sdk
  known-gap note. `src/data/third-party-notices.json` is regenerated: 854 packages, 847 with text.
- **Store build, not OTA:** `fingerprint.config.cjs` hashes the bundled licence notices, so
  dropping the package moves the fingerprint. The only input that moved is
  `bundled-license-notices`.
  - iOS `aafe6727bf63064ef0343fa607c1e99afbc01122` → `cbff982077f12cd695c440ec2826bd641ac0c072`
  - Android `5934d19e97cc7443cf22020e3794527da061cd0d` → `8b379f7c250ac3e3a1f105e79cd2a6cba68aa001`
  - The "before" values are GOO-1077's, which lands first in the same store build.
- `npm audit --package-lock-only` goes from 0 critical / 62 high / 8 moderate to 0 / 58 / 8. The
  four highs were @grpc/grpc-js (GHSA-m9gg-hp2v-232j, GHSA-f596-whhp-79r4) and the three firebase
  packages that pulled it in.
- Decision 004's GOO-1082 amendment and Decision 011's status line now record the final state:
  the package is uninstalled and the Jest coverage exclusion and transform entries are gone.

## 2026-10-12 — Expo 57 patch refresh and react-native-purchases 10.12.2, store build (GOO-1077, GOO-1076)

- `npx expo install expo@~57.0.28 --fix`, then `expo install --check` is clean. Every package stays
  on Expo 57's pins:
  - expo 57.0.28, expo-router 57.0.26 and expo-updates 57.0.26;
  - expo-notifications 57.0.22, which retries push-token requests after a transient failure (the
    GOO-965 family);
  - expo-modules-core 57.0.22, which fixes the iOS "app context has been lost" crash;
  - @expo/ui 57.0.23, plus patch bumps of expo-asset, expo-constants, expo-dev-client,
    expo-linking, expo-sharing, expo-splash-screen and expo-widgets;
  - jest-expo 57.0.6, kept as an exact pin (`--fix` wrote `~`).
- react-native-purchases ^10.10.2 → ^10.12.2. PurchasesHybridCommon moves 19.3.1 → 19.10.0, and
  with it purchases-ios 5.94 and purchases-android 10.26. That is native code. 10.12.2 keeps
  `LOG_OUT_ANONYMOUS_USER_ERROR = "22"`, the code GOO-1061 matches, and the RevenueCat suites pass
  (9 suites, 202 tests).
- What the RevenueCat bump does and does not bring, checked against the podspecs and the upstream
  changelogs. RNPurchases 10.12.2 depends only on `PurchasesHybridCommon` 19.10.0, which pins the
  core `RevenueCat` pod 5.94.0 (was 5.90.2) and Android `purchases` 10.26.0 (was 10.22.1).
  - Neither app installs `react-native-purchases-ui`, so RevenueCatUI fixes in that range do not
    ship. That includes purchases-ios #7836, the paywall crash on logout (RevenueCatUI 5.92.0).
  - PurchasesHybridCommon 19.8.0's fix for iOS ignoring `automaticDeviceIdentifierCollectionEnabled`
    in `configure` (#1956) is in the hybrid layer and does ship. Neither app sets that option, so it
    changes nothing today.
- It carries GOO-1076's lockfile-only advisory fixes, held for this build because any lockfile
  version change moves the fingerprint (below). They are proxy-addr 2.0.8, shell-quote 1.12.0,
  @modelcontextprotocol/sdk 1.32.1 and source-map-js 1.2.2, and they survive `expo install`.
  `npm audit --package-lock-only` goes from 2 critical / 63 high / 8 moderate to 0 / 62 / 8.
- The licence sweep is re-keyed to the installed versions. @expo/ui 57.0.23, expo-router 57.0.26 and
  expo-updates 57.0.26 point at npm gitHead `58da4eda`. The two @revenuecat/purchases-* 19.10.0
  packages point at tag 19.10.0. Each ref was fetched with a package.json version check; the texts
  and holders are byte-identical to the previous refs. `third-party-notices.json` is regenerated:
  920 packages, 913 with text.
- iOS fingerprint `238052eabeb9a5915dd63d678dd7ce04b52c39c4` (242 sources) →
  `aafe6727bf63064ef0343fa607c1e99afbc01122` (242). Android
  `8ffa7e28c497dff29187f1322d67fc8f338c0253` (243) → `5934d19e97cc7443cf22020e3794527da061cd0d`
  (243). Both were measured per platform with the installed `@expo/fingerprint`, on main and on
  this branch. **New store builds are required on both platforms.** Native packages move, and every
  lockfile version feeds the `bundled-license-notices` extraSource. Submit both store builds before
  any OTA targets the new runtime.
- Typecheck and test:ci pass (583 suites, 9,619 tests, 100% coverage), as do the licence gate and
  the notices checks. Still pending on the next TestFlight build: sign out and sign in again, and a
  purchase, with no `flow: revenuecat.logOut` errors in Sentry.

## 2026-10-12 — Supabase is the only backend: Firestore fallback removed (GOO-1082)

- The `EXPO_PUBLIC_USE_SUPABASE !== 'true'` path is gone. Its Firebase backend was retired: the
  GoodParts functions were deleted on 2026-09-23 and GOO-860 deleted the Firestore data.
  - `src/firebase/` is deleted. The stores, the pipeline watcher, the detail loaders and the auth,
    consent, notification and Live Activity services no longer branch.
  - The `USE_SUPABASE` export and every UI guard on it are gone. Letters, Visits, the
    self-finding practice, import, Ask and account deletion now always render.
  - `supabase/config.ts` throws at load when the URL or key is missing.
  - `assert-production-env.mjs` no longer checks the flag. Its expected-value mechanism had no
    other user and went with it.
- The gate before deleting: `eas env:list` showed `EXPO_PUBLIC_USE_SUPABASE=true` in production,
  preview and development. Since 2026-09-11 `assert-production-env.mjs` refused any production
  OTA without it, and every store build since 2026-09-16 used the production environment.
- Removed with the code:
  - the Firestore mappers and `dateFromTimestamp`
  - the forecast/synthesis stages from the drawn journey (`KNOWN_ENTRY_STATUSES` still
    recognizes them for old rows)
  - the `enabled` inputs of `usePromptNewChips` and `useEntryCompletionCard`
  - three never-shipped "unavailable" copy strings
- `firebase` stays in `package.json` for now, so the code removal alone leaves the fingerprint
  unchanged (iOS `238052ea…`, Android `8ffa7e28…`): OTA-safe. Uninstalling it is a separate
  change, because it moves the fingerprint.
- The context mesh follows. Decision 004 is marked superseded in part, with a GOO-1082 amendment
  recording the gate; Decisions 003, 005, 008 and 011 carry status lines and banners pointing to
  it, and their reasoning stays as history. The project intent says Supabase is the only backend.
  Decision 022 and the bounded-post-commit-await pattern drop their Firebase-branch mentions.
- The OTA publish workflow's test-job comment no longer says `EXPO_PUBLIC_USE_SUPABASE` drives the
  withdrawal lookup. It keeps that failure as history and says the remaining cloud flag,
  `EXPO_PUBLIC_CLOUD_TRANSCRIBE`, breaks no test today: the suite passes with it set. Unsetting
  `EXPO_PUBLIC_*` for the run is a guard against the next test that reads one.

## 2026-10-12 — RevenueCat logout of an anonymous customer counts as done (GOO-1061)

- `revenueCatNeedsLogout` asks for a logout when the SDK holds an anonymous customer and the
  session is permanent and not a claim. The native SDK refuses `logOut()` for an anonymous customer
  (code 22, "LogOut was called but the current user is anonymous."), while the test mocks always
  resolved. In the app the refusal skipped the identify that should follow, reached Sentry
  (GOODPARTS-IOS-1Y) and was retried three times, and `ensureIdentityReady` failed the purchase.
  `runLogout` now treats that refusal (`isLogOutAnonymousUserError`) as a completed logout,
  finished with the anonymous customer's info. Its refs move as for any other logout, and nothing
  is reported. Any other logout failure is still reported and retried. Pure JS, OTA.
- Decision 007 now lists `isLogOutAnonymousUserError` as the fourth `errors.ts` predicate, with the
  completed-logout outcome. The subscription intent states the logout-while-anonymous behaviour
  and the purchase readiness that follows it, as a new acceptance criterion.

## 2026-10-11 — Parts and Mentions rows say "1 entry" (GOO-1070)

- The Parts and Mentions tab rows rendered `${frequency} entries`, so a part or person met once
  read "· 1 entries". Both now use `entryCountLabel` (`src/utils/entryCount.ts`): "1 entry", "N
  entries". Tested for 0, 1 and 2, and on both tabs. Pure JS, OTA.

## 2026-10-11 — The welcome no longer promises an on-device download (GOO-1069)

- The first onboarding screen's line ended "On-device transcription needs a one-time 148 MB
  download, started on Wi-Fi." v1 is cloud-only (`ON_DEVICE_TRANSCRIPTION_SELECTABLE = false`,
  GOO-574), so every new user read about a download they would never get. The sentence is gone; the
  line reads "A quiet place to listen to them. Speak freely, on your terms.", as the web's download
  page already shows. A test holds the welcome to naming no download while on-device transcription
  cannot be selected. If it ships later, the sentence comes back behind the same flag. Pure JS, OTA.

## 2026-10-11 — Account-deletion manifest copy regenerated (GOO-1041 fence retention)

- `src/data/account-deletion-scope.json` restates why `public.person_delete_fences` goes with the
  account (fences per entry; linked kept with the entry, in-flight a day), regenerated from the
  backend manifest. The delete dialog's text is unchanged.

## 2026-10-11 — Review parts and people after an entry delete, and Delete Person (GOO-1041, app half)

- After a single-entry delete the flow confirmed (`kind: 'deleted'`: the "Entry deleted" and the
  "with exceptions" receipts, never kept, refused, unknown, not started or unavailable), the receipt
  gains a second button, "Review parts and people", beside its OK. It shows only when a fresh server
  read (`supabase/entryDeleteReviewReads.ts`, plain selects under RLS, pinned to the account the
  delete was offered to) finds a part or person that came only from that entry and was never shaped
  by hand. The candidates are the entry's parts and people, read when the confirm opens. Any failed
  read offers nothing. The pure rule is `services/entryDeleteReview.ts`; the offer and the in-memory
  handoff to the screen are `services/entryDeleteReviewOffer.ts`.
- New screen `app/entry-delete-review.tsx` (pushed card, `slide_from_bottom`): rows of name and kind
  with Keep / Delete, nothing chosen by default; a row's name opens part management or person
  detail, and the rows are read again on return. "Delete selected (N)" confirms, deletes each in
  turn (parts through the store's `deletePart`, people through the new `deletePerson`), then one
  read checks which are gone (`services/libraryDelete.ts`); any left shows the partial-failure
  alert. "Keep all" closes. Sentry breadcrumbs carry counts only; no PostHog event.
- Person detail gains a destructive "Delete Person" row at the bottom, for kind `person` on
  Supabase. Confirm, `delete_person` with the expected-caller header, then a read that the person is
  gone; on success the screen leaves with no alert, otherwise "We couldn't delete {name}. Please try
  again." A database without `delete_person` (PGRST202 / 42883) hides the row and the review's people
  for the run (`services/personDeleteAvailability.ts`), with no error shown.
- Every string is the copy Nick approved on 2026-10-11, in `components/journal/libraryDeleteCopy.ts`,
  pinned word for word by its test; "Part" and "Person" as row kinds are the only words outside that
  set. No native change; OTA.
- Copy (reviewed by the coordinator, 2026-10-11; Nick approves before merge): the entry-delete
  confirm replaces "Parts and people it mentioned stay until you change them. To remove a person,
  use Make a privacy request…" with "Parts and people it mentioned stay. If some came only from this
  entry, you may be offered a review afterwards to keep or delete them. To delete a person at any
  time, open them and choose Delete Person." The Delete Person confirm says "insights, reflections
  and past prompts may still mention them".
- PR #997 review: a part counts as shaped by hand when its description is the user's or is not
  proven model-written (`description_model_written_at` null; the migration that added
  `description_set_by` defaulted older parts to `model`), so the read selects both columns and
  `description`. The store's `deletePart` takes `expectedUid` and checks the session before each
  send, as `deletePerson` does. A delete confirmed before the entry's parts and people loaded reads
  them itself, and the delete waits for that read; a failed read offers no review. The entry screen
  leaves before the review read instead of after it, so it no longer flashes its loading and "not
  found" states. People are dropped before deciding to offer when `delete_person` is known missing,
  so a people-only review is not offered blank (`offerableItems`). One selected row is confirmed as
  "Delete {name}?", never "Delete 1 parts and people?". The review's and person detail's failure
  alerts no longer show after their screen closed. The privacy-controls, people and parts intents
  describe Delete Person and the review.
- PR #997 Sentry review: the deletes no longer reload the store each (`deletePart` and
  `deletePerson` take `{ reload: false }`); the review and person detail run one reload after the
  batch, bounded by `RELOAD_TIMEOUT_MS` (`reloadAfterLibraryDelete`), once busy has cleared and
  after navigating, so a stalled reload cannot hold the screen busy and Delete Person no longer
  flashes "Mention not found" before leaving. A reload that fails or times out is reported.

## 2026-10-11 — GoodParts 1.0.1 (store build)

- `expo.version` goes from `1.0.0` to `1.0.1`. 1.0 (build 100, runtime `697f86bb`) was approved and
  released on 2026-10-11, but that build predates every OTA since 2026-10-05: single-entry delete,
  kill switches, and the GRK-19 copy. 1.0.1 is built from main so App Store users get the current
  app. The version feeds the fingerprint, so 1.0.1 starts a new runtime. From then on, OTAs target
  1.0.1, and TestFlight build 102 (runtime `410079a8`) stops receiving them.

## 2026-10-11 — Account-deletion manifest copy regenerated (GOO-1041 PR A)

- `src/data/account-deletion-scope.json` lists `public.person_delete_fences.user_id` under the
  account, regenerated from the backend manifest. The delete dialog's text is unchanged.

## 2026-10-11 — Account-deletion manifest copy regenerated (GOO-1048)

- `src/data/account-deletion-scope.json` lists `public.resynthesis_owed.user_id` under the
  account, regenerated from the backend manifest. The delete dialog's text is unchanged.

## 2026-10-10 — The delete sweep counts from the latest begin; held entries re-read after cancels (GOO-1052, GOO-1053)

- GOO-1052: `loadStampedEntries` also reads `entry_delete_latest_begins()` and sets
  `StampedEntry.lastBegunAt`. `isSweepDue` takes the entry and counts the grace from the later of
  `deletingAt` and `lastBegunAt`, so a kept delete the user began again on an old stamp is not
  re-run and cancelled at once. A server without the RPC (`PGRST202`) counts from `deletingAt`, as
  before. The sweep reads the list again before each entry and takes each at most once, so a begin
  made while it worked through earlier entries is seen and an entry no longer stamped is skipped.
- GOO-1053: `flushOwedEntryDeleteCancels` answers the entry ids whose cancel went through instead
  of a boolean. The store's reload after a flush (`reloadAfterEntryDeleteCancels`, from `loadAll`
  and the sweep) re-reads each of those held outside the feed (GOO-1047), so its cleared stamp
  shows.
- Decision 038 explains both. No copy, no native change; the fingerprint is unchanged.

## 2026-10-11 — The provider sentence is on (GOO-1046)

- `DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED` is `true` (Nick, 2026-10-11). `partialDeletionMessage`
  now appends the approved provider sentence by default, only when `providerCopiesUnconfirmed`.
  User-visible, by OTA; no native change. Tests pin the default on and the flag-off path.

## 2026-10-11 — The provider sentence is on (GOO-1046)

- `DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED` is `true` (Nick, 2026-10-11). `partialDeletionMessage`
  now appends the approved provider sentence by default, only when `providerCopiesUnconfirmed`.
  User-visible, by OTA; no native change. Tests pin the default on and the flag-off path.

## 2026-10-11 — Account-deletion manifest copy regenerated (GOO-1041 PR A)

- `src/data/account-deletion-scope.json` lists `public.person_delete_fences.user_id` under the
  account, regenerated from the backend manifest. The delete dialog's text is unchanged.

## 2026-10-11 — Account-deletion manifest copy regenerated (GOO-1048)

- `src/data/account-deletion-scope.json` lists `public.resynthesis_owed.user_id` under the
  account, regenerated from the backend manifest. The delete dialog's text is unchanged.

## 2026-10-10 — The delete sweep counts from the latest begin; held entries re-read after cancels (GOO-1052, GOO-1053)

- GOO-1052: `loadStampedEntries` also reads `entry_delete_latest_begins()` and sets
  `StampedEntry.lastBegunAt`. `isSweepDue` takes the entry and counts the grace from the later of
  `deletingAt` and `lastBegunAt`, so a kept delete the user began again on an old stamp is not
  re-run and cancelled at once. A server without the RPC (`PGRST202`) counts from `deletingAt`, as
  before. The sweep reads the list again before each entry and takes each at most once, so a begin
  made while it worked through earlier entries is seen and an entry no longer stamped is skipped.
- GOO-1053: `flushOwedEntryDeleteCancels` answers the entry ids whose cancel went through instead
  of a boolean. The store's reload after a flush (`reloadAfterEntryDeleteCancels`, from `loadAll`
  and the sweep) re-reads each of those held outside the feed (GOO-1047), so its cleared stamp
  shows.
- Decision 038 explains both. No copy, no native change; the fingerprint is unchanged.

## 2026-10-11 — The provider sentence is on (GOO-1046)

- `DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED` is `true` (Nick, 2026-10-11). `partialDeletionMessage`
  now appends the approved provider sentence by default, only when `providerCopiesUnconfirmed`.
  User-visible, by OTA; no native change. Tests pin the default on and the flag-off path.

## 2026-10-10 — The single-entry provider sentence, corrected (GRK-19)

- `deleteEntryCopy.ts` `providerDisclosure` now reads "Our transcription provider may still hold a
  copy of this recording until its own retention period ends. We’ll ask it to delete it where we
  can." (Nick, 2026-10-10, GRK-19). "We’ve asked" was false when the receipt shows: the worker's
  drain sends the AssemblyAI transcript DELETE afterwards, and an `assemblyai_upload` has no
  delete call. User-visible, by OTA; the test pins it word for word.

## 2026-10-10 — Account deletion's partial alert, corrected (GRK-19)

- `deleteAccountCopy.ts`: both `partialMessage`s carry the wording Nick approved on 2026-10-10
  (GRK-19), word for word. "They are recorded for erasure and nothing you wrote remains" is
  withdrawn. The signed-out `partialTitle` is "Journal deleted"; the signed-in one stays
  "Account deleted". User-visible, by OTA; no native change.
- The hidden provider sentence ends "We’ll ask it to delete them where we can." instead of
  "We’ve asked it to delete them.": the drain sends the requests after the alert, and an orphaned
  upload has no delete call. `DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED` stays false until Nick has
  seen it on TestFlight.
- Tests pin both alerts word for word. Decision 038 records the decision.
- #986 review: `partialDeletionMessage(copy, {providerCopiesUnconfirmed, residueKnown})`. With
  `residueKnown` false it shows `partialUnrecordedMessage`, the partial message without "We’ve
  recorded them and will remove the ones we can", which nothing proves then. The settings seam
  test passes both facts. `context/intent/feature-privacy-controls.md` no longer says deletion
  removes "everything in it": it names what goes, the unconfirmed residue, backups and the
  provider's copies.

## 2026-10-10 — Kill switches in the app (GOO-1019, app half)

- The app reads the server's kill switches (`current_kill_switches('goodparts')`) at launch once a
  session exists, on every foreground and on reconnect: `supabase/killSwitchRpc.ts` (keys, parser),
  `supabase/killSwitches.ts` (the call, never throws: read, unavailable or failed),
  `services/killSwitches.ts` (the state, `isFeatureOn`, listeners, and an app-wide AsyncStorage copy
  under `goodparts:kill-switches`) and `hooks/useKillSwitches.ts`, mounted in `app/_layout.tsx`. No
  read on the Firebase fallback.
- Fail-safe, as Nick set it on 2026-10-10: the app keeps the last switches it read, and a failed
  read changes nothing. With nothing read, paywall and recording are on and cloud voice is off. A
  key the answer leaves out is on, and a server without the RPC has no switches, so all are on.
- `recording` off: `beginRecord` refuses a new start with the new `RecordRefusal` `'paused'`, after
  the stop and duplicate-start guards and before the model gate, and shows
  `RECORDING_PAUSED_MESSAGE` as its hint. VoiceOver and TalkBack speak it like the model's refusal.
  Queued takes still upload, transcribe and save.
- `paywall` off: `shouldBlockRecordingForTrial` takes `paywallOn` and never blocks without it.
  Purchases, the Pro button and Settings are unchanged.
- `cloud_voice` off: `transcriptionDrain/cloudVoicePause.ts` runs before `cloudOfflineGate` and
  holds a cloud take the way that gate holds an offline one: deferred, WAV kept, never failed, never
  sent to the on-device engine. Its card gets the new status `'paused'` (`markPaused`,
  `markPausedTranscription`, the `onPaused` callback). The gate waits for the stored copy first, so
  a cold launch does not hold takes on the default. A 503 `cloud_voice_paused` from `transcribe`
  throws `CloudVoicePausedError` (`cloudAssemblyAIParse.ts`). The drain records cloud voice as off
  and holds the take, with no Sentry event. When cloud voice goes from off to on, the drain runs
  again.
- The function gives the same 503 when its own read of the switch fails, so that answer may be a
  database blip. The drain then reads the switch again after 30 s, 2 min and 10 min
  (`SERVER_PAUSE_RECHECK_DELAYS_MS`), one timer however many takes wait. A read of on sends the
  takes, a read of off ends the rechecks, and a failed read waits for the next delay. Without
  this, a foregrounded, online app would hold its takes until the next launch. The budget belongs
  to one pause episode: it starts again once the server confirms the pause, or once
  `transcribe` accepts a cloud take (`noteCloudVoiceAccepted`), so a second glitch later in the
  session gets all three rechecks. Within an episode it holds, so rechecks that read on while the
  function keeps pausing cannot loop.
- The device copy is written in the order the switches changed, one write after another, so a
  slow write cannot leave an older copy for the next launch. Every server read, the hook's and
  the recheck's, claims `beginKillSwitchRead()`, and an older answer that lands after a newer read
  began is dropped.
- Copy, all in `services/recordingFlowMessages.ts`, approved by Nick on 2026-10-10:
  `RECORDING_PAUSED_MESSAGE` ("Recording isn’t available right now. Please try again later."; it
  names no timescale), `TRANSCRIPTION_PAUSED_LABEL` and `TRANSCRIPTION_PAUSED_DETAIL`. The
  offline card's two strings moved there too, unchanged.
- OTA-safe: JS only, with no package.json, dependency or native change.

## 2026-10-10 — Account deletion reports the provider's copies (GOO-1046)

- `accountDeletion.ts` calls `delete_account(p_with_providers: true)` and, on `PGRST202` only,
  the no-argument form. `summarizeDeletion` reads either answer; `DeletionOutcome` and
  `AccountDeletion` gain `providerCopiesUnconfirmed`.
- `partialDeletionMessage` appends the account-level provider sentence to the partial message
  when a copy is unconfirmed. Hidden behind `DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED = false`
  until App Compliance (GRK-19) and Nick approve it, so nothing the user sees changes. Decision
  038, *Consequences*.

## 2026-10-10 — A delete stamp belongs to the begin that set it (GOO-1050)

- Each delete attempt makes a stamp token (`entryDeleteStamp.ts`, a v4 uuid, made before begin so
  a lost begin answer can still be cancelled under it). `entryDeleteRuntime.ts` binds it into
  begin, cancel and the owed cancel; `entryDeleteFlow.ts` is unchanged apart from a `kept` result
  carrying it back for the launch sweep. `delete_entry` takes no token: a delete that already
  removed the recording finishes even after another phone's begin took the stamp over.
- `journalEntryDelete.ts` sends `p_stamp` to begin and cancel and, on `PGRST202` from a database
  without the token forms, sends the call again without it.
- `journalEntryDelete.ts` falls back on `PGRST202` only, never `42883`.
- The journal-load flush sends each owed cancel under the token it was owed with (PR #978 review).
  `beginEntryDelete` and `cancelEntryDelete` take the token as a required argument, null for
  none, so a call that drops it fails `tsc`.
- The owed-cancel ledger keeps every token owed for an entry (`{entryId, stamp}` each) and sends
  each; it still reads an earlier build's bare ids, sent with no token. The launch sweep cancels a
  kept re-run under its token and a refused begin with none. A re-run that threw gets no cancel
  from the sweep (PR #978 review): the flow already cancelled under its token, and a cancel owed
  with no token could be flushed after another phone's begin. No copy changes. Decision 038,
  *Stamp ownership* and *Known gaps*.

## 2026-10-09 — Single-entry delete, behind a copy-review flag (GOO-1040 PR 3)

- The entry screen's menu gains a destructive **Delete entry** action. It shows only when all of
  these hold: `DELETE_ENTRY_COPY_REVIEWED` is true (it is: approved by Nick, 2026-10-09, with App
  Compliance's GRK-13 edits), the backend is Supabase, the RPCs are deployed, and the entry is
  not processing. Decision 038 has the flow:
  1. plan on the phone;
  2. begin;
  3. remove the owner's recording;
  4. delete;
  5. verify, with one rescrub on residue;
  6. local cleanup, only after a confirmed delete.
- New: `deleteEntryCopy.ts` (all strings, plus pure `summarizeEntryDeletion` and `refusalMessage`),
  `entryDeletePlan.ts`, `entryDeleteFlow.ts`, `entryDeleteAnswer.ts`, `entryDeleteRuntime.ts`
  (lazily loaded by the store), `entryDeleteAvailability.ts`, `store/entryDeleteUpdate.ts` and
  `supabase/journalEntryDelete.ts`. The store gains a `deleteEntry` action.
- `ContentMenuAction.destructive` renders in `colors.errorText`. The trigger hint names the extra
  actions.
- `entry_deleted` joins `PRE_INSERT_SERVER_REJECTIONS`, because the backend manifest now marks it
  `provesNoEntryRow: true`. The generated `admit-rejection-codes.json` is regenerated.
- Review fixes:
  - a `kept` or `refused` answer after the recording was removed carries `recordingRemoved`, and
    its copy says the recording went instead of "Nothing was deleted";
  - a `delete_entry` refusal clears the stamp with `cancel_entry_delete`;
  - a `delete_entry` that throws is verified rather than reported as failed;
  - a begin refused as `entry_already_deleted` is verified, and this phone's take discarded;
  - the store's drop and reload choice moved into `entryDeleteStoreEffect`, and the action gained
    a real-store test;
  - the missing-RPC copy points at a relaunch, not an app update;
  - second review: a begin that throws, and an `unknown` result, clear the stamp with
    `cancel_entry_delete`; the flow checks the session before each step and stops after an account
    switch, owing the cancel to that account (`entryDeleteOwedCancels.ts`), which its next journal
    load sends;
  - the recording counts as removed only when Storage lists it among the removed objects;
  - a remove that throws no longer says the recording couldn't be removed (it may have been), and
    the store reloads after it;
  - an unsubmitted take's refusal follows its state: wait (or reconnect), retry or discard from the
    journal's top panel, or choose whether to send it;
  - the menu hint's clause for the action moved into `deleteEntryCopy.ts`;
  - after the rebase onto PR 1's final contract, a `delete_entry` refusal carries `stampCleared`
    and the store reloads after it, because `cancel_entry_delete` can now fail a parked take with
    no recording as `audio_missing` even when this phone removed nothing. PR 1 added no refusal
    code; its held post-enrichment re-send and resynthesis need nothing from the app;
  - a new delete takes over a cancel an earlier attempt owed only once begin answers `begun`, so a
    plan or begin refusal no longer drops the cancel the old stamp still needs;
  - a missing `delete_entry` (PGRST202, or 42883 from a function it calls) cannot have committed:
    the flow clears the stamp and returns an `unknown_refusal` that still carries
    `recordingRemoved`, instead of rethrowing with the stamp left;
  - a delete that throws reloads the journal before rethrowing, since begin's failure path has
    already sent a cancel;
  - a begin refused as `entry_already_deleted` or `entry_not_found` reloads the journal, so the
    gone row leaves the feed even when verify could not confirm it.
  - PR 1's final head ships `begin_entry_delete` with no client grant, so begin's "permission
    denied for function begin_entry_delete" (42501) reads like a missing RPC: the action hides
    with the existing "isn't available yet" line, and no cancel is sent. Other 42501s surface.
- The begin grant ships with this PR (`*_entry_delete_begin_grant.sql`, merged only once the PR 2
  worker is verified); the 42501 handling stays for a build that reaches a phone first.
- The journal keeps showing an entry under a begun delete (decision 038): `loadEntries` and
  `loadMoreEntries` read no `deleting_at` filter, and a test pins that, so a `kept` delete stays
  reachable for a retry. No new string.
- A take held as `entry_deleting` with no `submittedEntryId` may be the deleted entry's own, so a
  confirmed delete counts it in `localKept` (the plan's `heldJobIds`) instead of reporting a clean
  delete, and never discards it. No new string: the existing partial line names it.
- A take parked by a collection withdrawal (`received`, or `transcribing`) is offered **Delete
  entry** and planned, although its status reads as processing: decision 032 step 1 says no worker
  runs it while the withdrawal stands, so begin stamps it. The screen asks
  `active_processing_withdrawals` only for such a take, and an unreadable answer keeps the action
  hidden. A take at that status that is really running is refused by begin as `entry_in_flight`,
  with the existing "still being processed" line. No new string.
- A delete answered `kept` leaves its stamp, and a reinstatement then left the frozen take reading
  as processing with **Delete entry** hidden, though the server would take the delete. The app now
  reads `entries.deleting_at` for its own entries (`loadEntries` and `loadMoreEntries` select it,
  stepping down to the read without it while the database lacks the column) and carries it as
  `deletingAt`. Once no collection withdrawal stands, a stamped entry is offered **Delete entry**
  and planned as a retry whatever its status reads (`deletableWhileRunning`); the screen asks for
  the withdrawal only for a stamped entry still reading as running. A `kept` result now always
  reloads the journal, so the stamp is read.
- GRK-17's three strings (approved by Nick, 2026-10-09, owner session; per App Compliance), in
  `DELETE_ENTRY_STAMP_COPY` behind the same review flag:
  - Retry refused with `entry_deleting`, on the entry screen and the activity card: "This entry is
    being deleted. Delete it again to finish.";
  - a pending recording card held as `entry_deleting`, instead of the raw
    `entry_deleting [code=P0001]`: "This recording’s entry is being deleted. Delete that entry
    again to finish, then discard this recording." (the card keeps the refusal as its error, which
    the delete plan reads);
  - a delete in progress: "Deleting this entry…" under the entry's title, announced once as the
    delete starts (`useAnnounceOnEnter`), not when a screen opens on a delete already running.
  No help article quotes these moments, so goodparts-web is unchanged.
- Review fix: the entry screen's Retry is disabled while its delete runs (a retry then could only
  meet the stamp and say "Delete it again" beside "Deleting this entry…"), and a delete that
  starts clears an earlier Retry line.
- A take held as `entry_deleting` for the entry this phone just confirmed deleted no longer keeps
  "Delete that entry again to finish". The feed reads `client_submit_key` and `audio_object_key`,
  the server's own keys for the refusal, so the delete links each held take to its entry
  (`entryDeleteTakeLink.ts`) and settles this entry's as Retry would: WAV and record removed, the
  existing entry-deleted card (`settleTakeOfDeletedEntry`). Another entry's held take is left
  alone and no longer counted in `localKept`. No new copy, no server change.
- "Deleting this entry…" is also a polite live region, beside the one-shot announcement.
- Decision 038 records the two-phone stamp race as an accepted v1 risk (follow-up GOO-1050).
- Launch sweep for stamps left behind (PR 2 defers all model work while one stands): once per
  session, after the journal loads and with no delete running on this phone, the owed cancels are
  sent, then each stamped entry older than 10 minutes (15 by the device clock, a 5-minute skew
  allowance) has its delete re-run once, oldest first, and its stamp cancelled only if that was
  kept, refused with the stamp standing, or threw (`entryDeleteSweep.ts`,
  `entryDeleteSweepRuntime.ts`, `loadStampedEntries`). No prompt, no copy.
- Owed cancels persist in AsyncStorage per account and are read back on the first flush of a
  launch; nothing is written over a stored list that could not be read.
- Review fixes: a re-run refused by this phone's own plan (cards not in yet at launch) defers the
  entry for a later load instead of cancelling its stamp; changes made to the owed cancels before
  the launch's read are replayed onto the stored list rather than undone by it.
- A cancel refused as `session_mismatch` (the account switched before it was sent) is owed again,
  durably, to its own account, with no Sentry report; other cancel failures are still reported.
- With GOO-1047's entries opened outside the feed: `loadEntry` reads the same columns and steps
  down the same way, so such an entry carries its stamp and submit keys; a confirmed delete drops it
  from `detachedEntries`, and any other delete that reloads re-reads it, since `loadAll` never
  reaches it.
- `src/` and `app/` only. The fingerprint is unchanged (iOS `410079a8…`, Android `9cb33a07…`),
  so this is OTA-safe.

## 2026-10-09 — An analytics grant says which revokes it saw (GOO-1015)

- When the person says yes to analytics, the grant stores `seenRevokeAt`, the newest server revoke
  instant the last ledger answer showed. That covers its revoked rows, the account's off marker (now
  read with `my_consents()` through `loadAnalyticsRevokeMarker`), and this device's own recorded
  off. The outbox sends it as `p_seen_revoked_at`, and the server refuses the grant past any newer
  account_holder revoke, whatever the device's clock says.
- Nothing is claimed when the answer did not read the marker: the grant sends no such field and
  the server checks timestamps alone. "Saw none" is sent as the epoch.
- A grant waiting behind this device's own unrecorded off moves its seen instant past that off once
  the server records it, only when nothing else came between.
- The off marker is validated at millisecond precision (`ledgerMs`). Postgres sends microseconds,
  which Hermes' `Date.parse` refuses, so a valid marker would have read as unknown and the grant
  would have claimed nothing.

## 2026-10-09 — Deletion-scope contract regenerated: Shanks content reviewers (SAT-126)

- `src/data/account-deletion-scope.json` is regenerated from the backend manifest, which now lists
  `public.shanks_content_reviewers.user_id` among the account-level rows deleted with the account.
  Generated copy only: the delete dialog and every GoodParts behaviour are unchanged.

## 2026-10-09 — Entry detail opens any entry, not only the feed's newest page (GOO-1047)

- "Open entry" on a quote prompt card always landed on "Entry not found". Entry detail read its
  entry only from the store, which holds the feed's newest 20 until the feed pages, and quote-backs
  echo older entries on purpose. System rows, notifications and letters open older entries too.
  Recall cites only entries the store holds (its candidates come from them), so it was not affected.
- Entry detail now reads an entry the feed does not hold by id (`loadEntry`: the feed's columns
  and letter fallback, `toFSEntry`, RLS-scoped). While the read runs it shows loading. It says
  "Entry not found" only when the server answers with no row (deleted, or another account's), or
  when the route has no id. Until an account is signed in it stays on loading, so a cold-start link
  never reads as gone. A failed read offers Retry, and an account change reads again.
- The entry is held in the store's `detachedEntries`, apart from `entries`. In the feed it would
  move the paging cursor (the last element's created_at) past every row in between, and loadAll
  would drop it. The reflection watcher writes a late reflection to it. A settled pipeline and
  a retry re-read it after the feed reload, which cannot reach it, and the screen re-reads it when
  the live status settles on one the held row does not say (the watcher skips its reload while
  another load runs). The account clears it.
- A failed read says "Couldn’t load this entry. Check your connection." beside Retry, following
  the part and insight screens' wording. Nick reviewed it on 2026-10-09
  (`ENTRY_LOAD_ERROR_REVIEWED = true`). Set back to false, the screen shows the existing
  "It may still be loading, or it has been removed." beside Retry instead.
- Letters lists every letter again. `openableLetterRows` (GOO-787), which left out letters whose
  entry the feed had not loaded, is removed with its tests.

## 2026-10-09 — Generated contract copies for single-entry delete (GOO-1040 PR 1)

- `src/services/admit-rejection-codes.json` gains `entry_deleted` (a deleted take's replay,
  `provesNoEntryRow` false until PR 3 adds it to `PRE_INSERT_SERVER_REJECTIONS` in the same change)
  and `entry_deleting` (recoverable: the entry is under a begun delete).
  `src/data/account-deletion-scope.json` gains `public.entry_deletions.user_id`. Both are
  byte-for-byte copies written by `scripts/generate-app-contracts.mjs` from the backend manifests.
- No app code reads the new rows yet: the audio cleanup whitelist is unchanged, and the delete-
  account copy names no new item. JSON in `src/` only, outside the Expo fingerprint, so OTA-safe;
  there is nothing to ship until PR 3 adds the app's delete.

## 2026-10-08 — System view handoffs into Visits and both sides (GOO-979)

- The system view groups rows: "Showing up together", then "Pulling in different directions".
  Polarized pairs now show, under the second heading. On part detail, the group heads show only
  when both groups do.
- A supportive row whose first part is a known protector offers "Visit {protector} first". The
  Visit route carries ids only (`partId`, `edgeId`): part names are journal content, and a route
  reaches navigation state, Sentry breadcrumbs and logs. The Visit re-reads the edge by id and
  shows the opener above the question. While loading, after a failed read, or with the edge gone,
  it is a plain Visit. After the save, "Visit {guarded} too?" shows only on a settled 'granted'
  go-deeper consent for that part, read after the save. It replaces this Visit and never starts
  on its own.
- A polarized row offers "Hear both sides", which opens `/both-sides/[edgeId]`. Each side's two
  prompts show in turn with Next, then a closing reflection prompt with Done. Every prompt is
  read-only: there is no input and nothing saves. Saving a note waits for GOO-1045. Loading, failed and gone states show Back
  only.
- Opened from an edge, the Visit and the both-sides screen offer "I'm too blended right now",
  which pushes Self-Finding. On the Visit it shows only until a stance is chosen or a note typed.
- Copy: `SYSTEM_HANDOFF_COPY_REVIEWED` is true after Nick's GOO-711 owner review of the handoff
  copy on 2026-10-07. The new `SYSTEM_BOTH_SIDES_COPY_REVIEWED` is true after their review of the
  title, Next, Done and the too-blended label on 2026-10-08. Setting either back to false hides
  what it gates.
- A Visit opened from an edge does not record the edge yet; that column is GOO-1045. Only `src/`
  and `app/` changed, so this ships OTA.

## 2026-10-08 — Generated copy of the analysis error codes (GOO-1039 PR A)

- New generated file `src/services/analysis-error-codes.json`, a byte-for-byte copy of
  `backend/supabase/manifests/analysis-error-codes.json` written by
  `scripts/generate-app-contracts.mjs` (`--check` fails on drift). It maps each closed analysis
  error code to its fixed user copy. No app code reads it yet: the app still shows
  `entries.analysis_error`, which the worker now fills with that fixed copy instead of free text,
  so shipped bundles show plain sentences. Reading the code instead comes with decision 031's
  app step. JSON only, outside the Expo fingerprint inputs, so OTA-safe.

## 2026-10-08 — Sentry gets an app-scoped id, never the Supabase uid (GOO-1016)

- `Sentry.setUser` no longer receives the uid. `bindAppSentryUser` (`services/sentryUserBinding.ts`,
  called from `app/_layout.tsx`) sets a `gp-` + 32-hex id minted on the device
  (`services/sentryUser.ts`: Web Crypto when Hermes has it, else `Math.random`; never derived from
  the uid) and kept in AsyncStorage under `goodparts:sentry-user-id` with the uid it belongs to.
  Stable for one account on one install; cleared synchronously on every uid change, so sign-out
  now clears the user (it used to keep the last uid) and an account change never shows the old id;
  a different uid gets a fresh id, so two accounts on one device are not linked. A -> B -> A gives
  A a new id (one slot).
- `beforeSendEvent` / `beforeSendTransactionEvent` keep `user` only as exactly `{ id }` when it is
  the current app-scoped id, and drop it otherwise (a leaked uid, email or IP). App-only, so the
  four shared scrubber copies are unchanged. Native crashes read the native scope, which holds
  the app-scoped id or nothing. With nothing set (every cold launch until auth bootstrap and the
  AsyncStorage read resolve, signed out, or the moment between clearing the user on a uid change
  and the new id resolving), the native SDKs on iOS and Android fill `user.id` with their own
  per-install installation id. Release-health sessions carry that installation id as `did` all the
  time, whatever user is set (sentry-cocoa 8.58.0 `SentryHub`, sentry-java 8.31.0
  `Scope.startSession`). The id is random and scoped to this app, so the cross-app goal holds, but
  it is the same for every account on the install, so sessions, and native crashes from those
  moments, can link accounts on one device. JS events drop it in `beforeSend`; native crashes and
  sessions never pass through `beforeSend`. The public Sentry entry names both cases.
- `auth.ts` reports drop the uids they carried: `destinationUid`, `sourceUid` (merged-take
  warnings) and the `anonymousUid` tag and extra on a redeem failure, now `hasAnonymousSource`.
- `sentryPrivacyContract.test.ts` scans `app/` and `src/`: no Sentry scope setter but the layout's
  `Sentry.setUser` reference, and no capture or breadcrumb call naming a uid or user id.
- Existing Sentry issues keep the uid they were created with; nothing is re-keyed. JS-only, so OTA.

## 2026-10-08 — Collection consent covers every upload, asked inline, never in a modal (GOO-918)

- New collection disclosure `2026-10-08.2`: the title is now "Store and analyse your journal in
  the cloud?" (summary and full text unchanged byte for byte), with a new `CLOUD_DISCLOSURE_SHA256`
  (`eab0d5c5…6480`) and registry row. Every `2026-10-08` device grant stops counting, so everyone
  is asked once more. `CLOUD_DISCLOSURE_FULL_TITLE` is "How cloud storage and analysis work".
- Onboarding asks both consents on one card (`OnboardingConsent`, before permissions; 8 steps):
  two toggles, both off, "Allow both" or "Continue" (records only what is on, on `app_onboarding`).
  The transcription and analytics steps are gone. Back to the card shows a grant already in force
  as on and held, captioned to Settings › Privacy & data, and never records it again. Settings › Privacy & data gains the collection
  toggle (`CollectionConsentRow`: on grants on `app_settings`, reinstating an active withdrawal
  first; off is the existing withdrawal). Both use `ConsentToggleRow`, whose "Learn more" opens
  the complete signed text.
- One predicate, `collectionGrantStatus(uid, { mergedFrom })` (`services/collectionGrant.ts`):
  `granted` (current-version device grant, or the merged-from account's for that take, and no
  active 'collection' withdrawal), `missing`, or `unknown` (withdrawal authority unreadable; fails
  closed). Firebase mode uses the device grant alone. `hasCloudConsentForTake` is now a reading of
  it. `requireCollectionGrant` throws `CollectionGrantRequiredError` (its `status`, alias `reason`)
  before any network call; `isCollectionGrantRequiredError` is the guard, `mergedFrom` takes null.
- Backstops: `journalStore.addEntry` (both backends; a drain take passes `consentMergedFrom`),
  `renamePart`, `mergeParts` with a name, `renamePerson`, `updatePersonRelationship`,
  `createPartVisit`, `createSelfFindingVisit`, `askJournal` (a refusal is a failed fetch) and
  `suggestPartNames` (its edge function quotes the person's entries to the LLM).
- The drain's collection gate runs for every engine: an on-device (Whisper) take with no grant
  parks as consent-waiting like a cloud take, and resumes when a grant lands. A save refused by the
  backstop parks (missing) or defers (unknown) the take, never fails it.
- `seed_prompts` waits for the grant: `maybeSeedOnboardingPrompts` checks it after its own gate
  and, without it, retries on the next grant write that lands (`store/seedGrantGate.ts`), still at
  most once per account.
- Inline note (`CollectionConsentNote`, `useCollectionGrant`) on the letter composer, Visit,
  self-finding, Ask, part settings (rename and merge), suggested renames, the name suggestion card,
  the mention screen and its relationship picker (held, with the note inside, typed words kept),
  and the parked take's card. Screens check before sending, so a refusal leaves the text as
  written. Turning the switch on records the grant on `app_queued_prompt` (work held on the device
  waiting for it) and never changes the transcription choice. `unknown` says it could not check and
  sends nothing. The contract's names wrap these for other surfaces: `CollectionGrantNote({ status,
  onGranted })` and `useCollectionGrantStatus()` (`{ status, refresh }`, null while checking).
  A merge refused for the grant (Home banner, Needs you, Settings › Parts duplicates) and a rename
  refused in Needs you say nothing was sent beside the switch, and are not reported to Sentry.
  Settings › Parts shows one switch over both duplicates and suggested renames.
- The record-tap consent modal is gone (`TranscriptionConsentModal`, `consentDecline`,
  `reviewCloudConsent`, `shouldPromptCloudConsent`, `cloudConsentGrantedAtFor`, the `consent`
  record refusal). Recording always starts; the take is kept on the device and its card ("Saved on
  this phone, not sent") offers the switch. src only; no package, lockfile or app.json change.

## 2026-10-08 — Bring in past writing: pick or paste, review, consent-gated import, part suggestions (GOO-784, GOO-621)

- New `/import` screen, reached from home's **More ways to begin** (`importPast`) and from the
  last onboarding step (**Bring in past writing**, `importPastWriting`; Supabase only), needing no
  microphone. Pick a Day One JSON, Reflection CSV or Rosebud Markdown export
  (`pickJournalExport`: `expo-document-picker`, already in the binary since build 99 and imported
  from `src/` for the first time; the picker's cached copy is deleted once read; 16 MB read cap,
  checked against the larger of the picker's reported size and the cached file's own `File.size`
  before `bytes()`, so a provider that reports no size cannot make the app read an over-cap file;
  a cached copy whose size cannot be read (expo-file-system reports a failed stat as null) is
  refused as unreadable, unread, and still deleted)
  or paste text. `detectExportFormat` picks the parser from the name, mime type or content (a pasted CSV's
  header is read as its first RFC 4180 record with `parseCsv`, from a 64 KB prefix, so quoted
  headers and cells holding commas, doubled quotes or newlines are read as the parser reads them); a zip
  is refused with a pointer to the JSON inside. Every format is admitted as `journal_export`
  (`importSourceKind.ts`, a typed record so nothing defaults to `file`; GOO-780).
- The review step (decision 017's open question): `reviewJournalImport` applies every
  `import_entries` cap before confirm (50 entries, newest kept; 5 words; 20,000 and 200,000
  characters by code point; the 4,000,000-byte cap measured as jsonb renders it), so a confirmed
  import is never refused for size. It shows the count, the written date range, undated entries,
  a note for every parser warning and cap drop, and each entry with Leave out / Put back (each
  labelled with the entry's number, date and opening words for screen readers). A failed
  parse stays a failure and a partial one is marked partial; neither is offered as ready. Imported
  writing gets the crisis resources card a typed entry would.
- Consent first (GOO-918): the screen uses GOO-918's gate, `useCollectionGrantStatus()` for the
  status, `CollectionGrantNote({ status, onGranted })` for the note and `requireCollectionGrant`
  (`services/collectionGrant.ts`) as the backstop; `mergedFrom` is not passed, since an import
  belongs to the signed-in account alone. Until the status reads 'granted' the parsed import stays
  on the phone under the inline note (never a modal), shown only beside a Confirm: a failed read
  asks for no consent it could not use. 'missing' offers the collection switch, which reinstates an
  active 'collection' withdrawal first and records the grant on `app_queued_prompt`; 'unknown'
  says it couldn't check and offers the note's own Try again; the screen adds no retry.
  `submitJournalImport` calls `requireCollectionGrant` right before `import_entries` and fails
  closed; a refused Confirm says nothing was sent until the next Confirm, even when the next read
  is 'granted'. `ImportScreen.test.tsx` runs the real gate, hook and note over faked services and
  proves no upload without the grant, including a grant lost between review and confirm, a
  withdrawal lifted from the note, and an offline check.
- `importJournalEntries` calls `import_entries` through `withExpectedCaller` as the account that
  minted the client key (`mintImportClientKey`, minted on confirm, reused for retries, reset when
  the payload changes; a uid switch remounts the screen). Refusals map through `importRefusal`,
  the RPC's own codes (not the admit manifest); a per-entry refusal names the entry.
- After admission the screen shows the drain (`importProgress`, polled every 30 s while it runs;
  a long-pending batch reads as settled per decision 020) and the parts suggested from the
  writing (`loadJournalImportState`, `part_suggestion_run_status`, `part_suggestions`): Keep,
  Rename then keep (`confirm_part_suggestion` with `p_name`), Not this, or Let all of these go.
  Nothing joins the parts map until Keep. The end state never claims a kept part when none was
  (`let_go`, counted from the batch's confirmed suggestions); a failed Let all of these go says so;
  entries still unsettled once the import is overdue are counted as not finishing and the screen
  stops polling for them. A file the picker reports as too big is deleted from the cache unread.
  Keep, Rename and Not this are spoken with the part's name ("Keep: The Gardener"), and so are
  the rename field, **Keep with this name** and **Cancel**, so two cards renaming at once differ. A suggestion
  whose imported writing has all been deleted (`suggestion_evidence_missing`) says it can't be
  kept and to choose Not this, and is not reported to Sentry.
- The review removes NUL and unpaired surrogate characters from entry text, with a note: Postgres
  refuses them in jsonb (22P05) on every retry, which read as a network fault.
- Imported entries are marked apart: feed cards and entry detail show "From your past writing",
  date it by `occurred_at` (date only), "Imported" when undated, and entry detail never offers
  Share for one. A part kept from imported writing links its quotes on the day it is kept, so part
  detail's **Where it showed up** reads `entries!inner(source, occurred_at)` beside each appearance,
  dates an imported quote the same way, marks it "From your past writing" (row and screen-reader
  label), and orders the list by when each was written (`appearancesByWhenWritten`, now in
  `data/entryProvenance.ts`). `loadPartAppearances` applies that order before its limit: PostgREST
  cannot order by the mixed key, so it reads lived links (`entries.source <> 'import'`, by
  `created_at`) and imported ones (`= 'import'`, by `entries(occurred_at)` desc, nulls last) apart,
  each limited to 100, and merges them, so kept imports never crowd newer lived appearances out of
  "the 100 most recent". Client-only; no migration.
  `importNoShareContract.test.ts` holds the flow's source to no share, clipboard or
  link out.
- Lived takes only (`data/entryProvenance.ts`): the prompt seed gate, the first-session prompt and
  the streak and last-entry label ignore imports (decision 017). With imports beside the first
  take, a part prompt leads only when its part is linked to the take (`entry_parts`, by name);
  person prompts are skipped, as no client row ties a person to the take; a take with no part of
  its own gets the entry-grounded prompt. No server prompt carries the entry that raised it (a
  quote-back's source is always an older entry), so the first real take's hook still fires.
  An import is stamped when admitted and can fill the feed's first page, pushing a returning
  user's takes off it, so the page alone cannot say "one take" or date a streak. The journal
  snapshot also reads the newest 60 takes (`loadLivedTakes`: `entries` where `source = 'take'`,
  id and `created_at` only; optional, null on failure), and the first-session prompt, the streak
  and last-entry label and the seed short-circuit count the page's takes and that list together
  (`knownLivedTakes`). With imports on an incomplete page and no list, the hook stays quiet.
  An undated imported appearance is spoken "Open the entry from your past writing", never
  "from Imported".
- Context: new feature intent `context/intent/feature-journal-import.md`, listed in the project
  intent and linked from Onboarding (the last step's offer) and IFS Parts (suggestions, and
  imported appearances ordered by when written).
- src/ and app/ only: no package, lockfile or app.json change. Fingerprint measured before and
  after: iOS `410079a8add908781fc796619ae31e9a51c0a2ef` (242 sources), Android
  `9cb33a071e709110e8e99389791b332c7be74501` (243 sources), unchanged. OTA-safe.

## 2026-10-08 — Consent ledger restore: a dropped connection is not a Sentry error (GOO-968)

- `consentLedger` restore no longer reports a transport failure (`fetch failed`, `network request
  failed`, timed out, aborted, or a thrown `TypeError`). It runs on every foreground, so a lost
  connection while backgrounded paged as GOODPARTS-IOS-1T. The next foreground retries, and
  analytics still fails closed. `isTransportError` moves from `securityNoticeRpc.ts` to
  `utils/errors.ts` and is shared (re-exported there). src only, OTA-safe.

## 2026-10-08 — Deleting an Apple-linked account revokes Sign in with Apple first (GOO-837)

- New `src/supabase/appleRevoke.ts`: `appleAuthorizationCode()` opens Apple's sheet with no
  scopes for a fresh authorization code (a cancel is `AuthCancelledError`), and
  `revokeAppleSignIn()` sends it with `GOODPARTS_APPLE_CLIENT_ID` (`com.feelingmindful.goodparts`)
  to the `apple-revoke` edge function. Every failure is an `AppleRevokeError`: `mismatch` for a
  403 `apple_account_mismatch` (the code came from another Apple ID), `unavailable` for the rest.
  Sentry gets `apple_revoke_failed` with the reason and HTTP status only; the code is never logged.
- `accountAuth.deleteAccount` revokes after the re-check passes and before anything is deleted,
  when the live user (not `Account.provider`, since Apple can sit behind Google) has an Apple
  identity and the platform is iOS. A cancelled sheet rethrows and deletes nothing; a failed
  revoke deletes nothing and throws `AccountDeleteBlockedError` with
  `APPLE_REVOKE_MISMATCH_REASON` ("use the same Apple ID") or `APPLE_REVOKE_UNAVAILABLE_REASON`
  ("could not reach Apple … nothing was deleted … try again"). On Android, which cannot show the
  Apple sheet, the revoke is skipped, Sentry records `apple_revoke_skipped_platform` with only the
  platform, and the delete continues.
- `Account.appleLinked` (set only when true) marks an Apple identity anywhere on the account.
  `deleteAccountCopy(signedIn, { appleConfirm })` adds "Apple then asks you to confirm with your
  Apple ID…" before "It cannot be undone." for a signed-in Apple account on iPhone. The Settings
  tab passes it, shows a cancelled Apple sheet as nothing at all (no failure alert, nothing reset),
  and shows a blocked revoke under "Cannot delete yet".
- The goodparts-web help page (Account and devices › Deleting) says the same.
- src/ only: no package, lockfile or app.json change, so this ships as an OTA update.

## 2026-10-08 — Privacy request: correction says what it can and can't fix (GOO-896)

- `privacyRequestCopy.ts`: the **Correct something** detail names account details (name or
  email), says journal entries aren't rewritten and that parts can be renamed, merged or
  deleted in the app. Its next step stays "Email privacy@ with your reference and what needs
  fixing": no 250-word statement (CCPA-only; GoodParts is below its thresholds). No single-entry
  delete exists until GOO-1040, so the copy never offers one; the test fails if it does.
- Settings › Privacy & data: the **Your privacy rights** card now lists correction among the
  requests. JS only, so OTA-safe.

## 2026-10-08 — Analytics consent: onboarding step, Privacy & data toggle, ledger grant and revoke (GOO-969)

- `analyticsDisclosure.ts` holds the analytics disclosure Nick signed on 2026-10-08, byte for byte
  (`ANALYTICS_DISCLOSURE_TEXT`, `ANALYTICS_CONSENT_VERSION = '2026-10-08'`). Its sha256,
  `ANALYTICS_DISCLOSURE_SHA256` (`a81beed8…da39`), lives in `consentLedgerState.ts`, and
  `analyticsDisclosure.test.ts` holds the text, the hash and the generated registry row
  (`consent-disclosures.json`, publishedAt `2026-10-08 07:54:28+00`) together and pins the
  file's whole source to the version, like the cloud disclosure. `cloudDisclosure.ts` is
  untouched. The registry row makes the gate's registered versions `['2026-10-08']`, so a
  ledger grant of it now opens PostHog capture (decision 034).
- Onboarding gains a step after permissions (`OnboardingAnalytics`, `STEP_COPY[5]`, nine steps,
  eight with cloud transcription off). It shows the disclosure word for word and two answers,
  Allow and Not now, that share one style (`AnalyticsConsentChoice`, `analyticsConsentStyles.ts`):
  equally prominent, stacked, height floors rather than fixed heights for large text. Not now
  moves on and records nothing. Allow stores the grant for the signed-in account (or, with no
  session yet, unbound for the first account synced) and awaits `syncConsentLedger(uid)`,
  bounded at 8 s (`ANALYTICS_LEDGER_WAIT_MS`); the step moves on whatever happens, and a grant
  that did not land stays queued.
- The queue (`analyticsIntentState.ts`, `analyticsIntentStore.ts`, key
  `goodparts:analyticsConsentIntent`) is the cloud grant's outbox pattern: one unsent answer per
  account, keyed `analytics:<version>:<at>`. `consentLedger` restores it before the gate reads the
  ledger and sends it after the cloud grant (`analyticsLedgerOutbox.ts`, required lazily). A
  receipt opens the gate at once (`noteAnalyticsGrantRecorded`); `processing_withdrawn` drops the
  grant; a refusal is kept and reported once; a missing RPC stops sends until the account changes.
- Settings › Privacy & data has a "Usage analytics" switch under GoodParts controls
  (`AnalyticsConsentRow`). On opens the same disclosure in a sheet and grants only on Allow
  (channel `app_settings`). Off revokes: `setAnalyticsRevokePending` stops capture before
  anything is stored or sent, and the revoke goes to `revoke_analytics_consent('goodparts',
  'analytics-revoke:<at>')` (`revokeAnalyticsConsentRpc`), held across relaunches until the ledger
  records it. Every off has its own client key. The server's answer (`{at, previous_at,
  stamped_ids}`, kept server-side in `profiles.analytics_revoke_receipt`) is the only thing that
  credits this device's own off: a grant or a newer off that replaced an unrecorded off of this
  device lists it (`afterRevokes`) and the outbox sends it first, so its stamped rows count as
  seen, and the grant is re-timed past it only when `previous_at` was a marker the device knew.
  The server instant is kept per account (`revokedAt`), so a re-enable is stamped after an off
  that stamped no row, however slow the device clock runs. Any
  withdrawal in force holds the switch off. The switch is shown whenever the screen has an
  account, also while the withdrawals load or cannot be read (offline): then `paused` is `null`,
  turning it off stays available (a revoke needs no network) and turning it on waits for them.
  It is no longer remounted by each refresh.
- After a claim: the gate still drops a carried grant. When the ledger shows a live carried
  analytics row and nothing of the account's own, `AnalyticsClaimPrompt` (mounted in
  `_layout.tsx`, after unlock, never during onboarding) asks once, and remembers the ask per uid
  in the same store, whatever the answer. Not now (or a dismissal) also sends
  `revoke_consent('analytics')`, which stamps the carried row too, so the answer sticks for the
  account on every device and after a reinstall; `withAnalyticsRevoked` mirrors that locally.
- Needs the backend half (`20261008…_analytics_consent.sql`): until it lands, grants are refused
  as `unknown_consent_kind`, kept and reported once, and nothing is captured.
- JS only under `src/` and `app/`, OTA-safe.

## 2026-10-08 — Insights tab shows progress toward the first insight, and each insight its evidence span (GOO-1007)

- `insightProgress.ts`: before the first insight the empty state reads where the account stands
  against the worker's cold-start bar (`isEligible`): enriched takes only (imports, and entries
  still processing or failed, never count), each dated by `occurredAt ?? createdAt` as a UTC day.
  `building` shows "Patterns show up once you’ve journaled on a few different days." with
  "n of 6 entries · n of 3 days", plus "n of 7 days spanned" while the span is short; counts are
  capped at their bar. `unknown` (more pages to load, or an enriched row it cannot classify)
  shows the neutral "Patterns show up as your entries build up across different days." with no
  counts, since the account may already be past the bar. `eligible` shows "Looking for patterns
  across your entries. Nothing stands out yet." `CollectionStateView` gains `detailText` for the
  counts line.
- The thresholds come from `src/data/insight-eligibility.ts`, generated by
  `node scripts/generate-app-contracts.mjs` from the worker's `SYNTHESIS_CADENCE.eligibility`
  and held by `--check`; never edit it by hand. The entry feed now selects `occurred_at` and
  `source` (`rowToEntry` maps them) so the tab can count takes by their effective day.
- `evidenceSpan` (`insightEvidenceSelectors.ts`): "From 5 entries · Jul 6 – Oct 6", the cited
  count and the earliest-to-latest dates in the reader's calendar, one date for a single day and
  years only across a year boundary. It shows on each Insights card, in the card's accessibility
  label after the title, and under the "Entries behind this" heading, above the cited entries,
  on the detail screen.
- Insights now keep their id, `created_at` and read state across a refresh (worker half, see
  `backend/context/evolution/changelog.md`), so a carried-forward card keeps its place in the
  newest-first list and stays read.
- JS only under `src/` and `app/`, OTA-safe.

## 2026-10-08 — Entry citations read as a parenthetical (GOO-1010)

- The worker turns "(entry N)" into an `[entry:<uuid>]` token and consumes the parentheses with
  it, so the detail screen put a bare underlined title mid-sentence: "…pulling away Building a
  case." `insightRefs.ts` now splits text into `text` and `refs` segments (`splitCitations`), and
  both the detail screen and `plainEntryRefs` render each group as "(Title)", with adjacent tokens
  (separated by whitespace, commas or semicolons, or already in one parenthesis) as
  "(Title A; Title B)". Each title is its own link; the parentheses and `; ` are plain text,
  outside the underline.
- Parentheses that already wrap the group are consumed and re-added once, never doubled. A group
  inside a wider parenthetical ("(see [entry:…])") is not wrapped again. An unknown id keeps the
  "an earlier entry" fallback, parenthesized like any other. Legacy "(entry N)" prose and the
  date-only "(2026-10-08)" citations since GOO-1005 have no token and stay as written.
- A prose citation stays a noun: "In [entry:…], you…" reads "In Morning walk, you…", not
  "In (Morning walk), you…". A bare token after a preposition or at the start of a sentence is
  left bare; "and"/"or" between two bare groups keeps the first one's form. Elsewhere a bare
  token is a legacy parenthetical and is wrapped.
- `plainEntryRefs` (brief card, insights tab, copy/share) gives "(Title A; Title B)". Speech drops
  a whole group, so an already-parenthesized citation no longer leaves an empty "()".
- Render-time only: stored insights fix themselves. JS only under `src/` and `app/`, OTA-safe.
- Decision [037](../decisions/037-insight-entry-citations.md) records GOO-455 and this amendment.

## 2026-10-08 — Consent modals hug their content (GOO-1008)

- The cloud-transcription consent modal and the depth consent sheet are a `ScrollView` card capped
  at `maxHeight: '90%'`. A ScrollView defaults to `flexGrow: 1`, so both stretched to the cap with
  empty space below the buttons. Their `card` styles now set `flexGrow: 0`, and `cardContent` drops
  `flexGrow: 1`. The cards fit their content, keep the 90% cap, and still scroll past it.
- `consentPanelHeight.styles.test.ts` pins both, in light and dark.
- `ContentMenu` (the shared copy/share sheet, 7 callers) had the same symptom by another route. Its
  unstyled inner `ScrollView` kept `flexGrow: 1`, and under Yoga's default stretch errata it filled
  the sheet's 50% cap even with two rows. The ScrollView now takes `styles.scroll` (`flexGrow: 0`).
  A sweep of every modal and sheet cleared RelationshipPicker, MoreWaysSheet and RecordingSheet.

## 2026-10-07 — Layered cloud consent: version 2026-10-08 hashes the title, summary and full text (GOO-1003)

- `cloudDisclosure.ts` exports `CLOUD_DISCLOSURE_TITLE`, `CLOUD_DISCLOSURE_SUMMARY`,
  `CLOUD_DISCLOSURE_FULL` (the `2026-10-07` text, byte-identical), `CLOUD_DISCLOSURE_LINK_LABEL`,
  `CLOUD_DISCLOSURE_FULL_TITLE` and `CLOUD_DISCLOSURE_TEXT`, the first three joined by blank lines.
- Strict re-consent: `CLOUD_CONSENT_VERSION` moves `2026-10-07` → `2026-10-08` and
  `CLOUD_DISCLOSURE_SHA256` to `6b92866d…a24583`, the hash of `CLOUD_DISCLOSURE_TEXT`.
  `consent-disclosures.json` is regenerated from the backend manifest;
  `cloudConsentAccountContract.test.ts` approves the new source hash with `2026-10-08`.
- `consentLedgerState.test.ts` holds the TEXT join and its hash. `privacyCopyClaims.test.ts` pins
  the full-text claims to `CLOUD_DISCLOSURE_FULL` and requires the summary to name recordings,
  journal text, mental-health insights, the purpose, "cloud service providers" and
  "Settings › Privacy & data", with no overclaim.
- JS only under `src/` and `app/`, OTA-safe. goodparts-web's help pages quote only the title and
  "Not now", both unchanged.

## 2026-10-07 — Account-deletion scope lists session_apps; hook rollback steps (GOO-855, PR 1)

- `src/data/account-deletion-scope.json` is regenerated from the backend manifest to include
  `private.session_apps.user_id`. Data only, so the fingerprint is unchanged; the merge
  publishes an OTA with no behaviour change.
- `docs/rollback-runbook.md` adds the auth hook section. Before GOO-857, disable the hook; after
  it, fix forward. It also covers the connector allowlist: never a public client, and how to
  tell an already-removed row from a missed delete.
- The client bind (`bindMintedSession`, ensure-bound for anonymous sessions) is PR 2.

## 2026-10-07 — Rollback runbook rolls the worker back on AWS (GOO-999)

- `docs/rollback-runbook.md` §3 replaces the Cloud Run revision rollback with the AWS worker's
  rollback, and points evidence at the GOO-995 saturation samples. `apps/goodparts/CLAUDE.md` and
  decisions 003, 004, 007 and 015 get dated amendments naming AWS as the worker host. Docs only;
  no app code changes.

## 2026-10-07 — Cloud disclosure names AWS as the worker host; everyone consents again (GOO-996)

- The worker moved to AWS EC2 in us-east-1 (GOO-945). `CLOUD_DISCLOSURE` now says "processed by
  our worker and analysed by AI models on Amazon Bedrock, both on Amazon Web Services (AWS) in the
  US East (N. Virginia) region, us-east-1" where it said "processed by our worker on Google Cloud,
  and analysed by AI models on Amazon Bedrock in the AWS US East (N. Virginia) region, us-east-1",
  and so does the Settings privacy screen (`app/settings/privacy.tsx`). One clause names AWS and
  the region once for both.
- Strict re-consent: `CLOUD_CONSENT_VERSION` moves `2026-10-01` → `2026-10-07` and
  `CLOUD_DISCLOSURE_SHA256` to `471c3524…8f64a7`. Every existing grant stops counting; cloud takes
  are parked and the record-time or queued prompt asks again. `consent-disclosures.json` is
  regenerated from the backend manifest; `cloudConsentAccountContract.test.ts` approves the new
  source hash with `2026-10-07`.
- `privacyCopyClaims.test.ts` now requires the shared AWS clause, worker and Bedrock with the
  region, on both surfaces and bans "worker on Google Cloud".
- JS only under `src/` and `app/`, OTA-safe; `package.json` untouched. No goodparts-web help article
  quotes this copy.

## 2026-10-07 — Quote-back prompts show one attribution and one action (GOO-988)

- A quote-back prompt (GOO-757) said where it came from twice: "From your recent entries" under
  the quote and "From an earlier entry" beside it on the home card, plus a "From an earlier
  entry" heading over the quote on the prompt detail screen.
- Now `promptProvenanceLabel` returns "From an earlier entry" (`QUOTE_SOURCE_LABEL`) for a
  quote-back prompt that names no subject, so the provenance line is the one attribution, on
  the card and the detail screen. It never says "From your recent entries" there. A prompt that
  names its person keeps "About <name>". The card's accessible name ends with that line.
- The one action is "Open entry" (`QUOTE_SOURCE_LINK`): on the card only when it can open the
  source, and on the detail screen in place of "Open source entry", which loses its heading.
- Its accessibility label is now "Open entry, where this quote came from"
  (`QUOTE_SOURCE_LINK_LABEL`), replacing "Open the entry this quote came from", so it starts
  with the visible text and a Voice Control user can say "Tap Open entry" (WCAG 2.5.3).
- App-side only; the worker and prompt payload are unchanged. JS only, OTA-safe. No
  goodparts-web help article quotes these strings.

## 2026-10-07 — "Where it showed up" collapses again on Back (GOO-987 follow-up)

- Review of #891 found the expanded state survived a round trip: the part route stays mounted
  while `/entry/[id]` is pushed over it, so expand, open a quote, Back returned to the full list,
  contradicting "collapsed every time the screen opens". `PartAppearanceList` now resets
  `expanded` in a `useFocusEffect` cleanup, so it collapses on blur, out of sight, and never
  flashes expanded on the way back. Tested with a blur/refocus focus-effect mock.
- `intent/feature-ifs-parts.md` now describes the three-quote preview, the Show all / Show fewer
  toggle, the collapse on every open, the cap note under the expanded list only, and quote-less
  rows. The goodparts-web parts article no longer says every row carries a line.
- JS only under `src/`, OTA-safe.

## 2026-10-07 — System-view handoffs and polarized rows, hidden until review (GOO-955)

- `systemEdgesMapper` accepts polarized pairs between protector-role parts, with the same evidence
  floors and verdicts as supportive edges.
- `systemHandoffs.ts` decides the protector-first handoff (a supportive edge from a known protector
  role; the protected part is offered afterwards only on a settled 'granted' consent) and the
  both-sides sequence for a polarized pair (static prompts, then an optional note).
- `SYSTEM_HANDOFF_COPY_REVIEWED` is false, so polarized rows and both handoffs stay hidden until
  the copy passes the GOO-711 owner review. No screen wiring yet; pure `src/` changes are OTA-safe.

## 2026-10-07 — Make Speak freely home's primary control (GOO-977)

- TestFlight feedback found four equal-weight targets under the prompt cards, with free recording
  drawn as a grey dashed outline that read as a placeholder. Speak freely is now a full-width
  solid primary pill (52pt, micFill glyph, headline type, 24pt under the cards); its status line
  still appears directly under it, and it stays disabled without mic access and during a take.
- Find some calm first, Ask your journal and Write an unsent letter moved behind one quiet
  "More ways to begin" row that opens a sheet. Each sheet row shows its icon, title and existing
  hint; `moreWaysEntries.ts` decides which exist from `USE_SUPABASE` and `ASK_JOURNAL_ENABLED`,
  and the row is hidden when none does. The sheet holds screen-reader focus and returns it to the
  row on dismiss. See [Decision 013](../decisions/013-recording-surface.md).
- JS only (no new native dependency, nothing the fingerprint hashes), OTA-safe.

## 2026-10-07 — Declare iOS collected data (GOO-919)

- Added the eleven verified App Store privacy-label types to the native privacy manifest,
  retaining no tracking and existing required-reason API declarations. The config contract
  compares against an independent label snapshot; see [Decision 036](../decisions/036-ios-privacy-manifest.md).
- Both runtime fingerprints moved. This requires replacement binaries. The packaged IPA of EAS
  build 541fd50d (1.0.0, build 102) passed the app-level manifest check; see
  [GOO-672 verification](../../docs/app-store/GOO-672-verification.md). App Store Connect
  declarations were not changed.

## 2026-10-07 — Reuse Firestore detail mappers

- Moved part and mention detail-document conversion out of the Zustand store and into
  `journalStoreMappers.ts`, alongside the collection mappers. Field defaults and session
  guards are unchanged.

## 2026-10-07 — Drop the ChatGPT instruction from the privacy rights copy (GOO-936)

- Settings > Privacy & data no longer tells people to "disconnect GoodParts in ChatGPT settings".
  The connector is off (`/mcp` returns 503), so it pointed at a feature nobody can reach. A
  connected account still sees the ChatGPT card, which renders only when Auth lists a grant.
  JS only, OTA-safe.
- `CLOUD_DISCLOSURE` keeps "ChatGPT sharing requires a separate connection" (owner decision,
  2026-10-07). It states that a separate route exists; it is not an instruction. Changing it
  needs a new disclosure version, and older grants read as no grant, so every existing user
  would be asked to consent again. Remove it in the next material revision of the disclosure.

## 2026-10-07 — Share background notification task handling

- Silent-push and entry-processing tasks now share error reporting and journal refresh handling;
  the silent-push payload filter and task-specific Sentry tags stay distinct.

## 2026-10-06 — Interpolate OTA update IDs in the upload job (GOO-823)

- Moved `UPDATES_JSON` to the source-map upload job's `env`: EAS passed the step-level
  expression literally, leaving update/runtime IDs out of the logs. The existing dependency-free
  source-map suite now checks the expression's placement; see [Decision 010](../decisions/010-error-monitoring-sentry.md).
- Verify IDs in the upload log on the next normal publish. Do not re-run a publish to test.

## 2026-10-06 — Downgrade transient push-token network loss (GOO-965–968)

- Expo token requests that lose the network before an HTTP response now use the existing
  warning path, like token-service 5xx responses. Client-side 4xx failures remain errors.

## 2026-10-06 — Migrate existing keychain sessions (GOO-588)

- Session reads now migrate legacy keys to a v2 namespace, verify the new copy, then delete the
  old keys. This applies `AFTER_FIRST_UNLOCK` to existing TestFlight sessions without signing out.
  Removal and unreadable-session checks cover both namespaces; see [Decision 035](../decisions/035-secure-session-accessibility-migration.md).

## 2026-10-07 — Separate account deletion flow

- Audio purge, analytics reset, the pinned deletion RPC, and local outcome handling now live in
  `supabase/accountDeletion.ts`; the auth adapter supplies its session-scoped claim cleanup and
  sign-out steps unchanged.

## 2026-10-07 — Separate entry feed reads

- Feed listing, letter-column compatibility, and reanalysis now live in `journalEntryFeed.ts`;
  submission and audio-storage calls remain in `journalEntries.ts` with the same exports.

## 2026-10-06 — Reuse Supabase detail mappers

- Part and mention detail reads now use the existing shared row mappers, keeping their returned
  shapes aligned with the journal's list loads.

## 2026-10-06 — Separate recording queue admission

- WAV creation, durable queue admission, and pending-card notification now live in
  `recordingEnqueue.ts`; the recording service keeps capture lifecycle and delegates its stop handoff.

## 2026-10-06 — Mobile system relationships (GOO-954)

- Added the Parts-header system route and an “In your system” section on part detail,
  capped at three relationships. Reused GOO-953's RPCs, showing only the supportive type
  cleared by the eval. No strength values or model evidence quotes reach the UI.
- Added distinct source-entry counts, date links, optimistic dismissal with isolated rollback,
  account-generation scoping, focus refresh that clears stale correction errors, and a client
  Self-name backstop. Initial focus uses the mount read; later focus refreshes once.
- Added pure selector/copy and hook regression coverage. Recorded
  [Decision 035](../decisions/035-system-view.md) and updated
  [IFS Parts](../intent/feature-ifs-parts.md). iOS and Android device checks remain pending.

## 2026-10-06 — Isolate Supabase journal snapshot reads

- The parallel Supabase reads for a full journal refresh now live in a covered snapshot helper.
  Required feed reads still fail the refresh; optional insight, profile, and prompt failures keep
  their existing fallbacks.

## 2026-10-06 — Separate insight reads from the library adapter

- Insight list, detail, and read-status calls now live beside their schema-compatibility fallback.
  The existing `journal` and `journalLibrary` exports remain available.

## 2026-10-06 — Read and correct eligible system relationships (GOO-953)

- Added fail-closed mapping and RPC helpers for eligible supportive relationships, with source
  links and dismiss/confirm actions. The backend is authoritative for ownership and evidence floors.
- Crisis-adjacent candidates are hidden at the display boundary. App-scoped calls remain unavailable
  until the GoodParts app claim rollout lands.

## 2026-10-06 — Isolate transcription letter rules

- Letter addressee validation and recoverable-refusal classification now live in
  `transcriptionQueueLetterRules.ts`, separate from FIFO queue transitions. The queue module
  keeps re-exporting the same API; behavior is unchanged.

## 2026-10-06 — Separate transcription queue controls

- Pending-take counts, retry and discard actions, and merged-owner adoption now live in
  `recordingQueueControls.ts`. `recording.ts` retains its public exports while focusing on capture
  lifecycle and the stop-to-queue handoff.

## 2026-10-06 — Split existing-account sign-in phases

- The existing-account auth path now names merge-claim preparation separately from account
  switching and redemption. Claim durability, session checks, and queued-take ordering are unchanged.

## 2026-10-06 — Separate Whisper download from native context

- Resumable model download, filesystem and network handling, retry policy, and progress reporting
  now live in `whisperModelDownload.ts`. `whisperModel.ts` keeps native context lifecycle and
  transcription orchestration.

## 2026-10-05 — Cover Firebase entry detail mapping

- Firestore entry parts and people now use the store's tested mapper module instead of parsing
  untyped rows inside the coverage-excluded store. Field defaults and legacy person-id fallback
  remain unchanged.

## 2026-10-05 — Isolate account audio cleanup

- The paginated, best-effort purge of a user's private audio now lives in its own Supabase
  storage module. Account deletion keeps the same order and result reporting, while auth
  orchestration no longer owns the bucket listing and removal details.

## 2026-10-05 — Share Visit row validation

- Part Visit and self-finding list readers now validate their shared Visit identity and timing
  fields in one covered parser before mapping stance or label metadata. Cross-kind and partial
  rows remain excluded, and the distinct part-id requirement stays with the part mapper.

## 2026-10-05 — Add the opt-in daily question widget (GOO-647)

- GoodParts now offers an iOS Home Screen widget that opens the current daily prompt directly
  into its existing recording flow. App lock and opt-out publish a generic placeholder; the
  native extension changes the fingerprint and needs a store build. See [Decision 034](../decisions/034-curiosity-widget.md).

  Privacy clears now surface native update failures, prompt data hydrates before widget recording,
  and a local-midnight timeline expires stale prompt text and its deep link. Failed opt-out
  updates keep the settings toggle aligned with persisted state, and prompt refreshes no longer
  cancel pending preference hydration.

## 2026-10-05 — Clarify recording startup phases

- Recording startup now names the preparation, commit, and cancellation steps separately. The
  recorder keeps the same generation checks, native-start ordering, lifecycle hooks, and terminal
  updates while the long coordinator is easier to follow.

## 2026-10-05 — Keep account deletion scope in sync (GOO-952)

- The generated `src/data/account-deletion-scope.json` now includes relationship evidence,
  so the mobile contract stays aligned with the backend deletion manifest. The authority and
  generator are recorded in [Decision 022](../decisions/022-generated-backend-contracts.md);
  GOO-952's backend design is in
  [Decision 027](../../../../backend/context/decisions/027-part-relationship-evidence.md).

## 2026-10-05 — Share idempotent Visit creation boundary

- Part Visits and self-finding practices now share the session-pinned `create_visit` boundary.
  Their distinct RPC payloads remain explicit, while one helper owns session admission, server
  error conversion, and validation of the idempotent Visit id before either flow reports success.

## 2026-10-05 — Share account-scoped RPC failure classification

- Privacy requests, security notices, and account export now use one covered classifier for
  missing sessions, expected-caller changes, missing RPCs, and their own declared account
  transitions. Each adapter still owns its distinct rate-limit, notice-not-found, and other
  domain failures, so the user-facing outcomes remain unchanged.

## 2026-10-05 — Share active-session transcription notifications

- Pending, failure, offline, and already-submitted notifications now use one session-scoped
  callback boundary. The queue still suppresses cards for another account and reports each UI
  callback failure to Sentry, while those safeguards have one maintained definition.

## 2026-10-05 — Share accepted transcription-job cleanup

- The already-submitted, local-transcript, and uploaded-audio drain paths now use one terminal
  helper for the ordered queue completion, durable-record removal, and WAV cleanup. Each path
  still hands the entry to the feed before cleanup; one sequence now guards that invariant.

## 2026-10-05 — Give Firebase detail reads the shared session boundary

- The Firebase implementations of `loadInsight`, entry parts/persons, parts, and mentions now
  use the same covered monitored loader as their Supabase counterparts. Their existing document
  mapping and empty values remain intact, while one helper owns stale-session drops, Sentry
  reporting, and real-error rethrows across both backends.

## 2026-10-05 — Share local prompt subject assembly

- Part and person prompt generation now use one covered helper for blank-name filtering,
  deterministic template choice, prompt ids, and persisted subject references. The two explicit
  definitions retain their distinct template sets and `part`/`mention` vocabulary; prompt order
  and output remain unchanged.
  

## 2026-10-05 — Make deferred merge notice debt explicit

- The anonymous-merge retry now stores deferred `claim_not_found` notices as one count per
  account rather than a repeated list of identical account records. A later successful reload
  still fans out one notice for every affected claim, while the retry state now states its real
  data model directly and avoids repeated list allocation and filtering.

## 2026-10-04 — Keep existing-account sign-in risk data together

- The two existing-account sign-in refusal paths now build `AnonymousDataWouldBeLostError`
  from one typed data-at-risk snapshot. Entry, pending-take, and consent-waiting counts cannot
  drift between the paths; behavior and user-facing copy are unchanged. Guard and auth-merge
  tests exercise both paths.

## 2026-10-04 — Centralize SecureStore retry control flow

- The session read, write and pre-sign-in blob probe now share one covered bounded-retry runner.
  Each caller keeps its own failure recovery and breadcrumb copy, while the attempt classification
  and backoff cannot drift across the paths that protect an anonymous journal from a duplicate
  account.

## 2026-10-04 — Centralize RevenueCat identity guards

- The RevenueCat provider now names its repeated current-session and SDK-identity-ready checks in
  covered pure helpers. Purchase and customer-info paths keep the same queue, SDK calls, state
  updates, and error messages while sharing one definition of their account/session boundary.

## 2026-10-03 — Unify detail-loader monitoring

- `loadInsight`, `loadPart`, and `loadMention` now use the same monitored, session-scoped loader
  already used by the other detail reads. The rows retain their existing mapping and insight cache
  behavior; one helper now owns the stale-session drop, Sentry reporting, and real-error rethrow
  contract for every Supabase detail loader.

## 2026-10-03 — Sentry scrubber preserves untouched event arrays

- `src/services/sentryScrub.ts` now has one internal mapper for its arrays instead of five copies
  of the same map-and-compare routine. The mapper retains the original array whenever its children
  are unchanged, keeping the SDK's identity optimization for exception values, request query pairs,
  spans and breadcrumbs. `sentryScrub.test.ts` holds that contract when another event field changes.

## 2026-10-03 — "Needs you" inbox on Background activity (GOO-941)

- The activity screen opens with a **Needs you** section above the unchanged job queue: every open
  merge-parts, same-person (duplicate stage and relationship guard) and rename prompt, grouped in
  that order, each card with both names (or the current and suggested name), the model's `reason`
  when there is one (or the question itself: "These look like the same part." / "These might be
  the same person."), what the action does, provenance, and the action plus a final dismiss. A
  rename card is headed by the proposal, "Fixer to The Fixer", the joining word muted (read "Rename Fixer to The Fixer?"),
  as Settings > Parts' rename row now is too. Titles and reasons are never clamped in the inbox.
  Hidden when nothing is open. The queue below gets its own **In the background** heading; while
  decisions are open its empty card says "Nothing processing" with no "Back to journal", instead
  of "All settled" under three unsettled decisions.
- One source of truth: the inbox reads `journalStore.serverPrompts` through the same selectors
  (`selectNeedsYou` wraps `selectMergeCandidates` and `selectRenameSuggestions`) and the same action
  hooks as the Home and Mentions banners and Settings > Parts. Merge options are built once in
  `part/mergeActionOptions.ts`; the rename flow (collision → merge) moved into
  `settings/useRenameSuggestionActions.tsx`. Settings > Parts' duplicate row now runs on
  `useMergeCandidateActions`, so it gained the `expectedUid` session pin; its rename row pins
  `resolvePrompt` and the collision merge too. A test drives the real store: dismissing in the
  inbox or the banner makes one `resolve_prompt` call and clears both.
- Final dismiss per decision 024: "Not now" is now **Keep separate** (both banners, the Parts
  duplicate row, the inbox) and **Keep this name** (rename row, inbox). Accessible names start with
  the visible label ("Keep separate: Fixer and The Protector. You won't be asked again."), so voice
  control finds them, and the inbox says visibly that both are final. Every surface orders the
  primary action first, then the dismiss (Settings > Parts used to put the dismiss first). The
  rename-collision dialog's "Not now" is **Cancel**: it backs out, not a dismissal. Both banners
  show `reason` and, when more than one decision is open, a **View all N** link in the eyebrow row
  (away from Keep separate) to `/activity?focus=needs-you`, which scrolls the section heading clear
  of the status bar (animated unless Reduce Motion) and moves screen-reader focus to it, again when
  the push transition ends.
- `prompts.payload` is read by `supabase/promptPayload.ts`, which also parses the JSON *string*
  scalars every pre-GOO-939 merge row holds, so reasons and suggested names appear before the
  repair lands. Bad JSON, arrays and mistyped fields still read as no payload. `loadPrompts`
  selects `created_at`; the store keeps up to 50 open prompts (was 20). Home's prompt list reads
  the same array and has no cap of its own, so it can grow with it (the most any production user
  has open is 7).
- Provenance: prompts have no entry column and no payload carries an entry id yet (GOO-939's worker
  does not write one), so a card says "Came up on Oct 1" (no link). When the worker writes `payload.entryId` it becomes "From your entry
  on Sep 30", a link to the entry. It never guesses the entry from timestamps (wrong about half
  the time in production).
- The top-bar activity button's badge counts open decisions plus failed jobs (a calm number,
  capped at 99+, hidden from assistive tech) and its label names them first ("Activity, 2
  decisions waiting, 1 needs attention"). A rise is announced once, debounced, after the store
  has loaded; a sign-out or account switch resets that baseline, and a fall lowers it at once so
  a decision arriving right after a dismissal is still announced. The section is not a live
  region (Android re-read every card on each spinner). A merge, rename or dismissal announces its
  outcome, except a part merge whose Undo alert already says "Parts merged"; a failure is spoken
  on iOS too, where the inline error is not a live region. When an inbox card goes after an action
  there, focus moves to the section heading, or to the queue heading when it was the last; a card
  cleared from another device leaves focus alone.
- A part merge refused with `merged_name_collision` says another part already uses the name
  instead of inviting a retry that cannot succeed.
- JS only under `app/` and `src/`; fingerprint unchanged (`01c5b7317820715f299512a0cc3bb56f34c91772`
  before and after).

## 2026-10-02 — Owner-scoped store writes share their session-pin guard

- `expectedUidForSession()` now owns the pre-RPC caller-pin check used by part merges,
  person merges and server-prompt resolution. An omitted pin still uses the captured session;
  an explicit `null` still rejects a live account, so all three writes keep the same account
  boundary and `session_mismatch` behavior.

## 2026-10-03 — Recording telemetry cannot interrupt lifecycle work

- `captureRecordingException()` is the recording lifecycle's one best-effort telemetry boundary.
  It preserves each existing Sentry payload while ensuring a throwing reporter cannot interrupt a
  take, retry, background merge recovery, or native teardown. The lifecycle test covers the
  keep-awake rejection plus telemetry failure path.

## 2026-10-03 — Centralize library select columns

- Parts and people now each have one select-column authority shared by their list and detail
  loaders. Query shape and mapping behavior are unchanged; the covered library tests guard the
  existing contract.

## 2026-10-02 — Rollback runbook (GOO-908)

- `docs/rollback-runbook.md` covers rolling back a bad OTA group (`eas update:rollback`,
  `update:republish`, `update:roll-back-to-embedded`) and a bad store build, with the worker and
  migration steps beside them. Docs only; fingerprint unchanged.

## 2026-10-02 — Disconnect ChatGPT from Settings (GOO-901)

- Privacy & data shows a ChatGPT card only to an account Auth lists at least one ChatGPT grant
  for. The connector is off (GOO-862) and ChatGPT is out of the App Store copy, so the card must
  not advertise it: while it checks, when the check fails (no network, or the session moved to
  another account), and with no grant it renders nothing, no spinner and no copy. Anonymous
  journals and a missing session never read grants; an email sign-in does.
  Disconnect ChatGPT asks first, then revokes every OAuth grant on the account through
  `supabase.auth.oauth.listGrants()` and `revokeGrant({ clientId })` (supabase-js 2.116.0, already
  shipped). ChatGPT registers itself, so no client id is hard-coded.
- Auth first, then the ledger: `revoke_connector_sharing`, which sends no time (the server takes
  its cutoff from Auth). If the ledger call fails, access is already stopped; a note stays on the
  device and the next load of the card retries it, quietly for no network or a backend without the
  RPC yet; a refusal for good is reported once and dropped. A disconnect that revoked grants and
  stamped no row sends a Sentry warning. A grant already gone (404 `oauth_consent_not_found`) is success, so a second
  disconnect is harmless. The session's uid is checked against the account shown before the list
  and before each revoke, since Auth's endpoints cannot carry the expected-caller header.
- Copy says what did and did not change for each outcome: disconnected, disconnected but not yet
  recorded, partly disconnected, nothing changed, or a different account signed in. After a
  disconnect the card stays for the rest of the visit to show that message (a live region); the
  next focus re-reads the grants and, with none left, it is gone. A partial disconnect leaves
  grants, so the card and Disconnect stay. The rights copy is unchanged. Disconnect is outlined in
  its label colour (the hairline was far below 3:1) and shows a spinner and `busy` while it runs.
- New files: `src/services/chatgptConnectionState.ts` (pure), `src/services/chatgptConnection.ts`,
  `src/supabase/oauthGrants.ts`, `src/components/settings/ChatGptConnectionCard.tsx`;
  `revokeConnectorSharingRpc` in `journalConsents.ts`. OTA-safe: fingerprint measured unchanged
  (iOS `697f86bb`, Android `923b7593`).

## 2026-10-02 — Anonymous accounts are told the 12-month retention rule (GOO-934)

- `ANONYMOUS_RETENTION_NOTE` (`src/components/settings/settingsConfig.ts`): an anonymous account
  and its journal are deleted after 12 months without use, the same way as a self-serve account
  deletion, including asking service providers to delete their copies; opening GoodParts or
  signing in keeps it. It is the GOO-898 sweep's published notice.
- Shown to an anonymous user in Settings, appended to the "not linked to a sign-in" notice, and to
  everyone as an "Accounts that aren't signed in" card on Privacy & data.
- JS only: the Android runtime stays `923b75937ff0b0ef788cdeccd097d19c5f01ecd9` (measured before and
  after), so it ships over the air.

## 2026-10-02 — Export your data reads the whole account from the server (GOO-892)

- Settings → Export your data now calls `export_account_data()` (backend migration
  `20261002000009`) and writes the server's document as `goodparts-export.json`, instead of
  serialising the store, which held only what the app had loaded. The file now carries every
  entry, part, person, insight, prompt, visit, suggestion and import, the consent and withdrawal
  history, the account's privacy requests and acknowledged security notices, the profile and
  subscription state, and BecomingOne, Shanks and Simple Rituals history on the account.
  GOO-544 fixed this screen's copy and uid; this closes the completeness gap it left.
- `src/supabase/accountExportRpc.ts` (pure: parser, error mapping) and `accountExport.ts` (the
  call, with the expected-caller header). A document naming another account is refused as
  `session_changed`; a server without the RPC is `unavailable` and reported to Sentry, and the
  screen says so rather than falling back to the partial local copy.
- `src/services/accountExportCopy.ts`: the included list and one message per failure. The screen
  lists what the export holds instead of counts of loaded rows; the Settings row's subtitle reads
  "Your account from our servers · JSON".
- OTA-safe: `src/` and `app/` only.
- The screen keeps an account epoch, as `privacy-request.tsx` does (GOO-556): if the account
  changes while the export downloads, nothing is written or shared; if it changes while the file
  is written, the file is deleted and nothing is shared. The press handler no longer returns its
  promise, so tests can hold a response open.
- The caption names what the export leaves out: processing logs, pipeline jobs, rate limits,
  RevenueCat event and claim records, search indexes, device tokens, audio files and
  operator-only fields. It no longer claims everything the servers hold. The included list adds
  Simple Rituals.

## 2026-10-02 — Privacy controls are labelled GoodParts' own (GOO-836)

- Withdrawals of consent are now per app on the server (ADR 021 D3), and the app's withdrawal
  RPCs (`withdraw_account_processing(scope)`, `reinstate_account_processing(scope)`,
  `active_processing_withdrawals(uuid)`) mean GoodParts. The privacy screen's card is renamed from
  "Account-wide controls" to "GoodParts controls" and says it does not change the other apps;
  withdrawing for every app is by email. JS only; the fingerprint is unchanged (ios
  `697f86bb…`, 242 sources; android `923b7593…`, 243 sources, before and after).
- `src/data/account-deletion-scope.json` is regenerated from the backend manifest (the account
  group's description now says withdrawals are per app and kept by a per-app delete).
- Ship the OTA promptly after the migration merges (it auto-applies): until a bundle carries the
  new copy, its "Account-wide controls" withdraw GoodParts only. Confirm with `eas workflow:runs`.
- `journalWithdrawals.ts`: the fallback-bound comment names the `(user_id, app, scope)` index and
  the GoodParts-only read that keeps the answer at two active episodes. Comment only.

## 2026-10-01 — Separate Whisper download policy from recording utilities

- `recordingUtils.ts` mixed PCM capture and transcript helpers with the Whisper model's
  download URL, retry, disk-space and resume-integrity policy. The cohesive download policy
  now lives in `whisperDownloadPolicy.ts`; callers and tests import each concern from its
  owning module. Decision 002 now points to the relocated policy. Behavior is unchanged.
- GoodParts coverage remains at 100%; all 410 suites and 7,010 tests pass, as does typecheck.

## 2026-10-02 — Android tab bar is a Material 3 NavigationBar (GOO-924)

- `src/components/navigation/NativeTabBar.android.tsx` swaps the `SingleChoiceSegmentedButtonRow`
  for `@expo/ui`'s `NavigationBar` / `NavigationBarItem`: icon above a one-line label. The
  segments put icon, gap, label and the selected check mark side by side, so on a 411dp phone
  "Mentions" wrapped to "Mention / s"; 360dp phones got less room still.
- `TAB_BAR_HEIGHT.android` is 80 (M3 NavigationBar's height), up from the row's 72, so the Host
  does not clip the labels. The system-bar inset is still added on top (GOO-481), and
  RecordingSheet docks against the new height through `tabBarOccupiedHeight`.
- OTA-safe: the vC17 binary already contains `expo.modules.ui.NavigationBarView`, the change is
  `src/` only, and no dependency moved. iOS is untouched (`.android.tsx`).

## 2026-10-02 — Consolidate edit RPC identity validation

- The merge and undo mutations now share their existing non-empty response-id validation while
  retaining each RPC's diagnostic. Behavior and malformed-response coverage are unchanged.

## 2026-10-02 — Existing-account sign-in reads its stranded state in one place

- `src/supabase/auth.ts` now gathers the pre-switch entry, pending-take and
  consent-waiting counts through `strandedSignInState()`. The existing-account sign-in path
  keeps the same deadline and fail-safe semantics: unreadable entries or takes block the
  switch, while an unreadable consent-waiting count affects only the explanatory copy.

## 2026-10-02 — Store-status docs say the 1.0 submission was withdrawn

- `context/intent/project-intent.md` and `docs/android-play-release-runbook.md` no longer say
  version 1.0/build 96 is waiting for App Store review. They now match the live state: the
  resubmission was withdrawn on 2026-10-02 so the description could be corrected before any
  later resubmission.

## 2026-10-02 — App Store description no longer mentions ChatGPT

- The 1.0 en-US description dropped "Connecting ChatGPT is optional and requires separate
  authorization." The connector is off server-side (`/mcp` returns 503, GOO-862), so the line
  advertised a feature the app does not offer. App Store Connect was edited first, after
  withdrawing submission 857321d3; this file now matches the live copy byte for byte.

## 2026-10-02 — Shared the durable recovery-patch boundary

- `transcriptionPersistence.ts` now sends the merged-subject and refused-letter recovery paths
  through one durable-first patch helper. Each path keeps its own admission guard; a failed write
  leaves both snapshots unchanged, and a runtime discard during the write is still never restored.

## 2026-10-02 — Funnel events behind an analytics consent gate (GOO-776)

- The eight funnel events from 030 are wired: `app_opened` (`src/hooks/useAppOpenedMetric.ts`,
  mounted in `app/_layout.tsx`), `onboarding_completed` (`useOnboardingFlow.ts`),
  `first_session_started` / `first_session_completed` (`RecordingProvider.tsx`),
  `paywall_viewed` and `purchase_*` (`PaywallView.tsx`, Settings restore). Call sites go through
  `src/services/funnelMetrics.ts`; once-per-install flags are `src/services/analyticsOnce.ts`.
- Decision 034 amends 030's properties to product metadata only: `source` enums, and
  `product_id` / `period` on purchases. `paywall_viewed` gains `upgrade_button` for the top
  bar's Pro button, so `showPaywall` now takes its source.
- Analytics consent gate: `src/services/analyticsConsentState.ts` (pure) and
  `analyticsConsent.ts`, fed by `consentLedger.restore()`, which now reads `analytics` ledger
  rows. No analytics disclosure is registered, so the state stays `none` and no PostHog client is
  ever built. Needs Nick: analytics consent disclosure text and UI, then a backend migration
  widening the ledger's kind check.
- `posthog.ts` builds the client only on a grant, opts in or out with consent (re-asserting it
  after every `reset()`), and captures nothing until the account's identify has landed.
  `posthogConfig.ts` adds `defaultOptIn: false`, identified-only profiles, flags, remote config,
  surveys and exception autocapture off, a minimal `customAppProperties`, and the allowlisting
  `before_send` in `src/services/posthogBeforeSend.ts`. `posthogCapture.ts` also refuses the
  Sentry scrubber's content keys.
- Review fixes: `cold_start` waits for captures to open (consent and the identify landed, via
  `onPostHogCaptureOpen`), so a grant that beats the provider's identify no longer loses it. A
  grant identifies only the account it belongs to. A withdrawal or decline in a process with no
  client builds one opted out to empty what an earlier process persisted. An unreadable ledger
  pauses capture without purging. A grant before `configurePostHog()` still builds the client.
  Restore in the paywall and Settings ignores a second tap while one is running.
- Second review round: a take before the journal has loaded claims no first-session flag
  (`journalHistory` is `unknown`). `purchase_started` counts once the provider's preflight passes
  (`onReachStore`), not on the tap. A withdrawal in Privacy & data closes the analytics gate at
  once. Sign-out clears the ledger's foreground watch.
- `syncGoodPartsPostHogUser` reports success when no client exists (nothing to reset), so the
  provider no longer marks the reset failed before consent and skip a later claim's alias.
- OTA-safe: `src/` and `app/` only, fingerprint `fa6ad6bd` (286 sources) unchanged.

## 2026-10-02 — The in-app security notice banner (GOO-913)

- `src/components/securityNotice/SecurityNoticeFrame.tsx`, mounted in `app/_layout.tsx` inside
  `RecordingProvider` (so after unlock), puts the live security notice above every screen. The
  banner takes the safe-area top and the screens below read a top inset of 0, so it covers no
  control. A React Native `Modal` is its own window above the banner, so `ModalSafeArea.tsx` gives
  it the window's real insets back: the paywall sheet in Settings is wrapped in `ModalSafeArea`,
  and the merge picker in `app/settings/part/[id].tsx` pads by `useWindowInsets()` (GOO-493).
- `SecurityNoticeBanner.tsx`: a fixed "Security notice" label and an error-toned leading edge,
  the operator's title and plain-text body, an optional "Read the full notice" link (https on our
  own domains only), and "I’ve read this". There is no other way to dismiss it. The label, title,
  body and failure line scroll together inside half the window less the safe-area top
  (`src/services/securityNoticeLayout.ts`); the action row sits below the scroll with its text
  growth capped at 2x, so the button stays on screen at any Dynamic Type size. Accessibility focus
  moves to the title once per notice, with no separate announcement, and waits while a take or a
  recording modal holds the screen (`handoffBlocked`). The failure line is a polite live region.
- `src/hooks/useSecurityNotice.ts` reads `current_security_notice` on launch, on each account
  change, on every return to the foreground and on reconnect (never while offline), and records
  the ack with `ack_security_notice`. An ack that fails, or is tapped offline, keeps the banner
  with an inline explanation and is retried on the next foreground or reconnect. The notice on
  screen and an owed ack are kept on the device (`src/services/securityNoticeCache.ts`, one
  AsyncStorage key for one uid), so an offline launch still shows the banner and an owed ack is
  sent after a restart; the server's answer always replaces that copy. The rules are a pure
  reducer, `src/services/securityNoticeState.ts`; the calls are `src/supabase/securityNotices.ts`
  and `securityNoticeRpc.ts`. An old server (missing RPC), no session or the Firebase fallback
  show nothing and no error; a dropped connection is a breadcrumb, not a Sentry event.
- `src/data/account-deletion-scope.json` regenerated (the `why` text only).
- OTA-safe: `src/` and `app/` only, fingerprint `fa6ad6bd` (286 sources) unchanged.

## 2026-10-02 — A deleted account's privacy request reads as "account changed" (GOO-912)

- `src/supabase/privacyRequestRpc.ts`: `privacyRequestFailure` maps the server's new
  `account_deleted` refusal (migration `20261002000002`, a request filed with a deleted account's
  still-valid session) to `session_changed`, as it already maps `account_claimed`. Nothing is
  filed, and the screen shows "Your account changed". The email fallback for other failures is
  unchanged. Before this, a build would have shown the generic failure. OTA-safe: `src/` only,
  fingerprint `fa6ad6bd` (286 sources) unchanged.
- Older bundles still on devices map `account_deleted` to `failed` until they take this OTA, so
  for that edge they show the generic failure copy with the email fallback. Accepted: the app
  signs out after `delete_account`, so the window is a reused token within the hour.

## 2026-10-02 — Home says what a finished entry found (GOO-911)

- When an entry recorded in this session reaches 'enriched', a "What this entry found" card
  appears under Home's greeting: "Your entry about Teddy is ready", then "1 person · 2 parts
  (1 new)" or "No parts or people this time". Over a 2-minute window it adds "New insight",
  "3 new prompts below", "Reflection ready" and merge lines such as "Possible match: Teddy and
  Theodore" (each once). Tap opens the entry; it goes on ×, when the next take starts, when Home opens the
  entry another way, on an account change, or on a blur after it was seen with the window closed.
  Session-scoped, latest entry only. Decision 033 supersedes the "no done state" rule for Home.
- The trigger is decision 016's transition rule (`findNewlyEnriched`), so entries done at launch
  never show a card. New versus updated is `first_seen` / `first_mentioned` at or after the
  entry's effective date (GOO-620), read by one entry-scoped request, `loadEntryFindings`, because
  the store's top-20 parts and people usually miss what a new entry created. Reads: on appearing,
  on each prompt sync and reflection change, at +30/75/120 s; single-flight, at most 8 per card,
  none in the background or after the window.
- Takes only: no card for an import or an entry with `occurred_at` (the first read, now carrying
  `entries.source`, drops it before it shows), none for an entry finishing while a take is in
  flight, and nothing buzzes or speaks during one. A data-generation bump in the same account
  keeps the status baseline, so an entry in flight across a deferred merge claim still gets its
  card. A backdated entry never claims "new".
- Reads: the first one always runs (a completion found after its window shows closed rather than
  stuck loading); none start in the background, a queued one included; a slow read from an
  earlier completion of the same entry is dropped. The late-item announcement's quiet period
  restarts when a count changes, not only when a category appears.
- One success haptic and one VoiceOver announcement of counts ("Entry ready. 1 person, 2 parts
  noticed."), only when Home is focused and the app active; late items are spoken once, coalesced
  after 3 s, at most twice; items already there at the first read join the first announcement.
  The card's label includes "Still looking for more" while the window is open. No names, no focus moves. Reduce Motion skips the `Motion.gentle`
  entrance.
- Server prompt cards that arrived since Home was last seen wear a "New" chip, judged by content
  (`type|targetKind|targetId|targetId2|text`) because suggest-prompts re-inserts the open set
  after every entry. Leaving Home, including backgrounding the app on it, clears them. The card's
  prompt count and the chips leave out a prompt held back for a pending take (GOO-730). Marks
  only; the order is unchanged.
- No analytics, no breadcrumbs; a failed read goes to Sentry tagged `flow:
  entryCompletionFindings` without the entry id. Supabase only.
- `src/`, `app/` and `context/` only. Fingerprint unchanged: iOS `697f86bb…`, Android
  `923b7593…` before and after.

## 2026-10-02 — Cloud grants are recorded in the server consent ledger (GOO-893)

- A cloud grant now records the surface it was given on (`channel`) and, once the server ledger
  acknowledges it, `recorded: true`. The stored grant is the outbox: `consentLedger.ts` sends the
  signed-in account's unacknowledged grant to `grant_consent` under `cloud:<version>:<at>` on every
  uid change, every return to the foreground, every grant that lands and every cloud take reaching
  the drain's consent gate. A grant from an older bundle is sent as `device_backfill`. Nothing
  waits on it: a failed send keeps the grant, an old server is reported once and not called again
  until the account changes or the app relaunches, a refused disclosure is reported as a release
  bug, and a withdrawal, or one since reinstated that is newer than the grant, drops the device
  grant.
- Sign-in or reinstall restores state from `my_consents()` (`reconcileWithLedger`, pure, in
  `consentLedgerState.ts`): an active collection withdrawal drops the grant; a live row for exactly
  `CLOUD_CONSENT_VERSION` restores it; any other version never restores; a grant the server revoked
  is dropped. It runs again on every return to the foreground, so a withdrawal made on another
  device stops counting here without a relaunch. The engine choice is never touched.
- Withdrawing collection on the privacy screen also forgets the device grant, so after a restore
  the next cloud take asks again (decision 003 amendment).
- `CLOUD_DISCLOSURE_SHA256` (in `consentLedgerState.ts`) is held by test to the sha256 of
  `CLOUD_DISCLOSURE` and to the generated registry copy `src/services/consent-disclosures.json`.
- `src/` only. Fingerprint unchanged: iOS `697f86bb…`, Android `923b7593…` before and after.

## 2026-10-01 — The day's card stops re-offering the person you just answered (GOO-910)

- Home's daily fallback card read "…with Teddy", then "…with Marisol" after a take on Teddy, then
  "…with Teddy" again after a take on Marisol. `pickPrompt` was `generated[localDay % length]` over
  `loadParts`/`loadMentions`, sorted by frequency with no tiebreak. A take raised its subject's
  frequency, the list reordered, and the same index landed on another person; the Marisol/Teddy tie
  then came back Marisol-first and the index landed on Teddy. The wording was `TEMPLATES[i % n]`,
  so it moved with the position too, and `answersOnce` never retired a local daily card.
- `pickPrompt` now takes the prompt whose key (`kind:id` of its part or person, else its own id)
  hashes lowest with the day (FNV-1a finished with murmur3's fmix32, ties to the lower key;
  without the finalizer the `general:0`..`general:3` ranks moved together and the general prompts
  won a third of the days instead of their share). That is independent of order and of
  length: sorting by id would fix the order, but a new or merged part still shifts every index,
  while with the lowest hash a joining prompt moves the pick only if it wins itself. The template
  comes from a hash of the subject id.
- A part or person with an entry since local midnight, or a pending take, is dropped from the
  pool before the pick, after `generatePrompts` has decided on the onboarding seed, so a fully
  answered day falls to a general prompt, never the seed. Entries now read and carry
  `subject_kind`/`subject_id` (both selects; the columns predate the letter ones), and the pending
  card carries its job's subject (`notifyPending` takes the job), so the card leaves the moment
  the take stops. `answersOnce` holds for a daily part or person card, so its prompt screen
  reads answered; the subjectless daily card stays on offer. `loadParts`/`loadMentions` add
  `.order('id')` as a tiebreak. `localDayNumber` moved to `src/utils/localDay.ts`.
- Tests first: a replay of the report (day 20727; 15 parts, 19 mentions, 4 general; the card
  starts on Teddy, moves to Marisol once his take stops, and never comes back to him as Teddy then
  Marisol go 5→6 with the tie flipped) failed on main with the Teddy card back, and passes now, with
  invariance to reorder and pool growth, a take-after-take replay, and a fair-share test over
  2,000 days. Known limit, documented in `pickPrompt`: the pool is the top 20 parts and top 20
  mentions, so a subject evicted from it mid-day takes the card with it. The card leaves when the
  take stops (the pending card is created at enqueue), not when recording starts. A placeholder
  entry written after a missed reload keeps the take's subject, so the card does not come back. `src/` and
  `app/` only.
  Fingerprint unchanged: `fa6ad6bd` (286 sources) before and after, so it ships over the air.

## 2026-10-01 — Share Visit creation response validation

- `createPartVisit` and `createSelfFindingVisit` now use the same `create_visit` response
  guard. Their payloads remain separate because a part Visit must omit `p_label`, while a
  self-finding practice must send no part or stance; only the shared server result contract
  is centralised. The existing Visit RPC tests cover both successful ids and malformed results.

## 2026-10-01 — Make a privacy request in the app and get its reference at once (GOO-668)

- New `app/settings/privacy-request.tsx`, linked from Settings, Privacy & data as "Make a privacy
  request in the app", beside the email link (now "Email a privacy request instead"). The person
  picks what they want (see what we hold, get a copy, delete, correct, stop collection or
  sharing, appeal) and sends it. The screen then shows the reference, the receipt time, the
  date we respond by and what happens next; that screen is the acknowledgement. It also lists
  the account's past requests with where each one stands. The copy states the 45-day timeline
  and the 45-day extension limit, and says we never need journal entries or a password.
- Works for anonymous journals, which have no email to write from. A journal with no server
  account, or a server without the RPCs (`PGRST202`/`42883`), gets the email route instead of
  the form. The sixth request in a day gets the limit explained and the email route.
- Review fixes before merge. An anonymous journal is told before and after sending that a copy
  of its data can't be emailed (no account to confirm the address), and pointed to Export your
  data in Settings or to signing in; only a signed-in journal is told we reply to its email.
  The receipt replaces the form, scrolls into view and is announced to screen readers, as are
  send failures. A ref guard stops a fast double tap filing two requests. When no session can
  be read at all (`getAccount()` returns identity-unknown with no uid; it never throws) the
  screen says the account couldn't be read, with a retry, instead of "no journal account".
  Correct and appeal say before sending that a follow-up email is needed; a withdrawal's
  receipt states the 15-business-day limit; the options form a labelled radio group.
- `src/supabase/privacyRequests.ts` makes the two calls, pinned to the uid the screen read, and
  never throws. `src/supabase/privacyRequestRpc.ts` (parsing and error mapping),
  `src/services/privacyRequestCopy.ts` and `src/services/privacyRequestScreenState.ts` are pure
  and at 100% coverage. RNTL wiring tests cover the screen and the new link.
- `src/` and `app/` only. Fingerprint unchanged: iOS `697f86bb`, Android `923b7593`, combined
  `fa6ad6bd` (286 sources) before and after. Build 100 may already be cut from `013e9d71`
  without this screen; its users get it by a later OTA.

## 2026-10-01 — In-app privacy copy names Amazon Bedrock, not the retired AI Gateway

- GOO-887 retired the Vercel AI Gateway route, but the privacy screen and the cloud disclosure
  still said journal text goes through "Vercel AI Gateway and its listed inference providers".
  Both now say it is analysed on Amazon Bedrock in the AWS US East (N. Virginia) region,
  us-east-1, in the web subprocessor list's (GOO-885) words: Bedrock refuses any model that
  would need to store prompts or outputs, and model invocation logging is off, so our AWS
  account keeps no copy of them. The privacy screen also carries AWS's own no-training
  statement, attributed to AWS. No flat "AWS stores nothing" claim.
- `CLOUD_CONSENT_VERSION` stays `2026-10-01`, corrected in place: the GOO-878 text reached no
  device (its EAS updates target runtimes no build has; newest builds are iOS 99 and Android
  16). The disclosure-hash guard in `cloudConsentAccountContract.test.ts` now approves the new
  text for that version. Decision 003 records the evidence; decision 015 gains a current-routing note.
- App Review notes (`docs/app-store/review-notes.txt`) and the GOO-654 launch checklist's
  paste-ready copy follow; the notes must be re-pasted into App Store Connect.
- `privacyCopyClaims.test.ts` now rejects "AI Gateway", "inference providers", OpenRouter,
  DeepInfra and flat AWS no-storage claims in app sources and store text, and pins the Bedrock
  wording on the privacy screen, the disclosure and the review notes.
- `src/`, `app/` and docs only; the fingerprint is unchanged (iOS `697f86bb`, Android `923b7593`). No shipped binary has either runtime, so the correction first reaches users in build 100 (GOO-816), not by an OTA to current installs.

## 2026-10-01 — Anonymous journals see the withdrawal controls (GOO-668)

- Settings → Privacy & data gated "Account-wide controls" on `signedIn`, so an anonymous
  journal saw only "Sign in to manage account controls": withdrawing future collection or
  optional sharing meant creating an account first. Anonymous journals are server accounts and
  the withdraw/reinstate RPCs already accept them (`authenticated` role, `auth.uid()`). The
  screen now gates on the session's `uid`; a session with no uid still gets the sign-in prompt.
- The read and both actions are pinned to the uid the screen read and showed (`account.uid`)
  rather than the journal store's uid, so `assert_expected_caller` refuses the request if the
  session moved after the tap (GOO-525), anonymous or not.
- The journal module now loads through an inline `require` instead of `import()`, which jest
  cannot run here; that is why the screen had no tests. New `PrivacyScreen.test.tsx` covers
  anonymous, signed-in, no-session, read-failure and action-failure paths.
- `src/` and `app/` only, so the Expo fingerprint is unchanged. Reaches installs by OTA.

## 2026-10-01 — Delete-account copy states the RevenueCat customer delete; Sentry sends no default PII (GOO-891)

- GOO-862 gate items 6d and 7. Both delete confirmations (`deleteAccountCopy`) said RevenueCat
  keeps the subscription records, but the deletion drain deletes the RevenueCat customer
  (GOO-883, GOO-881). They now say the RevenueCat customer record is deleted soon after (the
  drain is asynchronous, so no time is promised) and that Stripe and the app stores keep their
  payment and purchase records under their own terms.
- GOO-867's "deleting does not cancel a subscription" was wrong for web purchases: deleting the
  RevenueCat customer cancels a RevenueCat Billing (web) subscription at once. Both messages now
  say "does not cancel an App Store or Google Play subscription; a web subscription is cancelled
  when the RevenueCat customer is deleted", the web policy pages' wording, and to cancel a store
  subscription first. Decision 032 and the Play runbook's data-safety note follow.
- GOO-862 gate item 4b: `Sentry.init` states `sendDefaultPii: false` (@sentry/react-native 7.11
  has no `dataCollection` option). Navigation transactions keep `useFullPathsForNavigationRoutes`:
  the name joins navigator route names, which expo-router takes from file patterns
  (`__root/settings/part/[id]`), and goodparts-ios's last 30 days hold no UUID in any of them.
  `beforeSendTransactionEvent` and `beforeSendEvent` now parameterise any UUID in the
  transaction name and the `route.name` / `previous_route.name` trace attributes as a backstop
  (an error carries the active route too), and `beforeBreadcrumb` does the same for navigation
  breadcrumbs' message and `from`/`to`. App-only, in
  `src/services/sentry.ts`, so the four `sentryScrub` copies are unchanged.
- `src/` and `app/` only; the fingerprint is unchanged (`fa6ad6bd…`, 286 sources, before and
  after). Reaches installs by OTA.

## 2026-10-01 — A swept anonymous account's PostHog person is erased when nothing live owns it (GOO-882)

- Decision 032's §4 table gains `posthog_person_if_orphan`. Its new subsection covers the lookup,
  the ownership rule, deleting by uuid and the covered settlement. "Why an inbox" now explains
  the admit by kind. GOO-882 moves from Open to Outcomes. Open now lists the pending-claim sweep
  and the PostHog backoff split across two kinds. The PostHog key's owner item is `person:read` +
  `person:write`.
- No app code changes.

## 2026-10-01 — A claimed anonymous journal's RevenueCat customer goes with its destination (GOO-881)

- Decision 032 states the rule: a claimed source's RevenueCat customer lives exactly as long as
  the account its journal ended up in. The claim records it in `claimed_revenuecat_customers` and
  the destination's deletion registers it for the worker's v2 erasure (`20261001000005`). The GOO-881
  Open item moves to Outcomes; a server-side transfer stays open as a GOO-765 follow-up, and the
  Open list notes the customer a later renewal can recreate until then. A claim chain hands on
  claimed PostHog ids as well as customers.
- Decision 007: erasure does not depend on the post-claim `syncPurchases` transfer.
- `src/data/account-deletion-scope.json` is regenerated from the backend manifest, which places the
  new table's `destination_user_id` under account-level rows. Data copy in `src/` only, so the
  fingerprint does not move.

## 2026-10-01 — The ChatGPT App RevenueCat project holds no uid customers (GOO-884)

- Decision 032 records that RevenueCat erasure covers `projbf601b57` only, and that this is
  complete. The second project, "GoodParts ChatGPT App" (`proj87df0bb5`), has zero customers,
  one Test Store app, no webhook and no configuration change since 2026-08-01. Nothing on main
  points at it. Every uid-keyed customer (mobile `logIn`, web `/upgrade`, the worker webhook)
  lives in `projbf601b57`, the project the worker's v2 erasure targets.
- Docs only: no code, package or `app.json` change, so the fingerprint does not move.

## 2026-10-01 — In-app and store privacy copy matches the GOO-868 web wording (GOO-878)

- GOO-666 finding E10: the BAA's training opt-out does not reach AssemblyAI's de-identified use,
  and EU is its processing endpoint while account metadata and logs may be processed in the US.
  The app no longer says "AssemblyAI (EU)", "never used to train" or "we do not permit training":
  - `app/settings/privacy.tsx`: names AssemblyAI's EU processing endpoint, marks deletion of our
    uploaded copy best-effort, says our AssemblyAI account is opted out of model training and that
    we never use the journal to train AI.
  - `onboardingStepCopy.ts`, `permissionsCopy.ts`: "we never use it/the audio to train AI".
  - `cloudDisclosure.ts`: the same two changes in the consent text, so `CLOUD_CONSENT_VERSION`
    moves to `2026-10-01` with its approved hash. Every existing cloud grant is stale and the
    record-time prompt asks again before the next cloud upload.
- `deleteAccountCopy`: both confirmations name what a delete does not reach, as the consumer
  health policy does: purchase records at RevenueCat, Stripe and the stores, and error reports
  already sent to Sentry.
- New `src/__tests__/privacyCopyClaims.test.ts` fails on any of the old overclaims in `src/` or
  `app/`.
- `sentryScrub.ts` header: `user` is the pseudonymous account id `app/_layout.tsx` sets, not
  "never set". Header only, so the three copies' parity is unaffected.
- Docs: `docs/app-store/review-notes.txt`, the Play data-safety rows in
  `docs/android-play-release-runbook.md` (audio, Sentry, deletion exceptions) and the proposed
  store wording in `apps/goodparts-web/GOO-654-LAUNCH.md`. The store consoles themselves are
  owner steps.
- Only `src/`, `app/` and docs changed: no package, `app.json` or plugin change, so the
  fingerprint does not move and this ships by OTA.

## 2026-10-01 — Sentry filters `uid`; Play scripts take `--package` (Simple Rituals Android)

- `src/services/sentryScrub.ts` adds `uid` to `CONTENT_KEYS`, beside `email` (GOO-877): an
  exact-key match, so `ritualId`, `documentId` and `sourceUid` are untouched, and a `uid` URL
  parameter was already masked by `SENSITIVE_PARAMS`. Simple Rituals passed the auth uid whole
  into `extra`; the BecomingOne and worker copies take the same line, as their parity tests
  require. Tests: `uid`/`UID` are content and `scrubData` filters them.
- `scripts/lib/play-api.mjs`: `resolvePackageName()` reads `--package <name>` or
  `--package=<name>`, then `PLAY_PACKAGE_NAME` (blank means unset), then the default
  `com.feelingmindful.goodparts`, and rejects a malformed name or a valueless `--package`
  rather than falling back to GoodParts.
  `callApi` and `withEdit` take `packageName`; a 401/403 hint names the app. `play-status.mjs`
  prints `Reading Play state for <package>` on stderr (so `--json` stays clean) and reports the
  package; `play-promote.mjs` prints `Play app: <package>` before the dry run or commit, and
  still refuses production. Still not npm scripts. New `scripts/play-api.test.mjs` (node:test,
  offline: fetch stubbed, runs stop at a missing key), run by `ci.yml` beside the OTA source
  map helper's test.
- Fingerprint unchanged, measured before and after: iOS `697f86bb`, Android `923b7593`.

## 2026-10-01 — PostHog uses a random analytics id; account deletion reaches PostHog and RevenueCat (GOO-867)

- `src/services/posthogConfig.ts` sets `disableGeoip: true`. The SDK default was `false`, so
  GeoIP was on. `assertGeoipDisabled` throws if it ever goes missing.
- New `src/services/analyticsIdentity.ts`: `resolveAnalyticsId(uid)` calls the
  `analytics_identity()` RPC pinned to that uid. It caches per uid, shares concurrent lookups,
  and returns null on any failure, including a session that now holds another account.
- `src/services/posthog.ts`:
  - `syncGoodPartsPostHogUser` maps uid → analytics id inside a serial queue, so PostHog's alias
    and identify get the analytics id and never the uid. A reset applies at once and drops any
    identify still waiting on its lookup.
  - New `flushAndResetPostHog()`: flushes for at most 2 s, then resets, clears the cache and
    empties the SDK's persisted send queues (`src/services/posthogQueues.ts`). `reset()` keeps
    those queues in `@posthog/core` 1.55.2, so an unsent batch would otherwise go out on a later
    flush and recreate the deleted person; `posthogQueues.test.ts` checks it against the real
    `PostHogCore`.
- `analyticsIdentity.ts`: a lookup still in flight when the cache is cleared no longer writes
  the deleted account's mapping back.
- `flushAndResetPostHog()` invalidates queued identifies before the flush, not after it: an
  identify landing during the flush would miss the batch the flush snapshotted.
- `src/supabase/auth.ts` `deleteAccount()` calls `flushAndResetPostHog()` before `delete_account`,
  so nothing recreates the PostHog person the server registers for erasure.
- `deleteAccountCopy`: both confirmations say deleting does not cancel a subscription, and to
  cancel it first in the App Store, Google Play, or wherever the user subscribed. The worker now
  deletes the RevenueCat customer, after which the app can no longer show the subscription.
- Decision 032 supersedes 030 §3 for PostHog; RevenueCat keeps the uid. `docs/metrics/README.md`
  is updated.
- Only `src/` and docs changed: no package, `app.json` or plugin change, so the fingerprint does
  not move and this is OTA-safe. PostHog stays disabled until `EXPO_PUBLIC_POSTHOG_*` ships,
  which waits on the owner items in 032.

## 2026-10-01 — Play data-safety row for push identifiers matches the Expo disclosure (GOO-876)

- `docs/android-play-release-runbook.md`: the "Device / push identifiers" row now says what Expo
  receives: the native token, an installation identifier and app identifiers at registration;
  the token, generic text and a completed or failed outcome per push (GOO-866); and version,
  platform, channel and an installation identifier on update checks. Reminders are local. Docs
  only; no app code changed.

## 2026-09-30 — Scrubber sanitizes spans and the transaction request; `email` is content (GOO-877)

- `src/services/sentryScrub.ts` (the authority) now also scrubs a transaction's spans: each span's description and attributes, the trace context's root-span
  `data`, and the request's `url` and `query_string`. In `url`, `http.url`, `url.full`,
  `http.target`, `url.path` (any key ending in `url`), and in `http.query`, `url.query`,
  `http.fragment` and `url.fragment`, the values of `user_id`, `uid`, `token`, `access_token`,
  `refresh_token`, `apikey`, `api_key`, `key`, `signature`, `sig`, `code`, `email`, `phone` (and
  any `…token`, `…signature`, `…credential`, `…secret`, `…password`, `…apikey` name, or a content
  key) become `[Filtered]`, credentials before the host go, and every UUID becomes `[Filtered]`.
  UUIDs are masked because Supabase storage paths start with the auth uid; Sentry's span grouping
  parameterises ids anyway, so grouping loses nothing. The path and other parameters stay. Span
  attributes also go through the content-key denylist at any depth, plus those sensitive keys.
  `email` joins the content-key denylist. Scanning stays linear (index scans, one split, a
  fixed-width UUID pattern, input cut at `MAX_SCAN_CHARS`), with hostile-input timing tests.
  `beforeSendTransactionEvent` already runs every transaction through `scrubEventSafely`, so the
  wiring is unchanged and still fails closed. The worker, BecomingOne and Simple Rituals copies
  take the same body. `src/` only: fingerprint `697f86bb` (iOS) and `923b7593` (Android), measured
  before and after, so OTA-safe.
  Review follow-ups: `QUOTED_FIELD_START` starts a match only where a hyphenated word does
  (`(?<![\w-])`), since a bare `\b` made `a-a-a-…` quadratic once every span description and
  span-data string went through `scrubText`; 300 hostile 16K spans now scrub in about 120 ms.
  Email addresses are filtered in free text, URL paths and PostgREST filters (bounded index scans
  from each `@`), and any key ending in `email` or `emailAddress` is content. Fetch, xhr and http
  breadcrumbs get the span URL treatment for `url`, `http.query` and `http.fragment`; in span data,
  breadcrumb data and request headers any string that looks like a URL is URL-sanitized at any
  depth. The request's tuple-form `query_string` and its headers are scrubbed (`Authorization` and
  `Cookie` filtered). Span descriptions mask `<sensitive>=value` outside a query, keeping
  SQLSTATE/PostgREST codes. Span URLs mask Firestore document paths and hash-route parameters, the
  trace context's `data` gets only the span pass, `gen_ai.*` message and instruction attributes are
  filtered, and a transaction that cannot be scrubbed is dropped rather than sent as a skeleton.

## 2026-09-30 — Scrubber denylist covers Simple Rituals and Firestore (SIM-237)

- `src/services/sentryScrub.ts` filters `ritual(s)`, `ritualName(s)`, `ritualTitle(s)`, `n`, `sub`, `subtitle(s)`, `document(s)`, `documentData`, `fields`, `stringValue`, `referenceValue` and `customData`, and `scrubText` strips Firestore document paths
  (`documents/…` and `users/<uid>/…`, cut to `documents/[Filtered]` and `users/[Filtered]`).
  Simple Rituals now keeps a fourth copy, checked against this one by its parity test. No
  GoodParts capture site sends a key the additions catch. `src/` only, so OTA-safe.
  It also filters Firestore's description of a rejected value (`but it was: …`, `Unsupported field
  value: …`), a bare `Failing row contains (…)` and the value of any `<content key>=`, each to the
  end of its line; completion notes are left to the `note` suffixes; and a fail-closed event keeps
  `debug_meta`, so it still symbolicates.

## 2026-09-30 — Scrubber denylist covers the meditation apps (BOI-25)

- `src/services/sentryScrub.ts` filters `mood(s)`, `intention(s)` and `dialogue(s)`, and any key
  ending in `reflection(s)`, `note(s)` or `prompts`. BecomingOne now keeps a copy of this scrubber
  (Shanks Awareness shares it), checked against this one by its parity test, so a key goes here
  first. No GoodParts capture site sends a key the additions catch.

## 2026-09-30 — A tapped entry push opens the newest result, not a named entry (GOO-866)

- The worker's completion push no longer carries `entryId` (GOO-666 finding E4: Expo relays it and
  has no US-state processor terms). Its data is `{ outcome }` only. `src/services/entryPushTapRoute.ts`
  picks the entry by when it finished, not when it was recorded, because Retry, reanalysis and a
  long take finishing after a short one all push for an entry that is not the newest. Among loaded
  entries in the push's terminal state (`enriched` or `failed`), created no later than the push
  (plus 2 minutes of clock skew), it opens the one whose `updatedAt` is nearest the push, within 24
  hours. Nearest rather than latest-before, because post-enrichment writes the entry again after
  the push. Only when none qualifies (a stale snapshot) does it fall back to the oldest entry still
  running, created within the same window. With neither, the tap opens the Journal. Known limits:
  a retitle after the push, or an import enriched in the same minutes, can win the tap; it still
  opens one of the user's own entries.
- `src/services/entryPushTapRouter.ts` holds the tap wiring that `app/_layout.tsx` used to. A named
  (legacy) entry opens at once. An outcome-only tap on a cold start waits for the first applied
  journal load (`loadsApplied > 0`, since a superseded load clears `isLoading` with nothing
  written), for at most 10 seconds, so a load that lands minutes later never pulls the user off
  what they opened since. A second tap replaces a pending first. The notification's `date` is
  seconds on iOS and milliseconds on Android, so `notificationDateMs` infers the unit from its
  size. A payload that still names its entry opens that entry, as before.
- Foreground suppression (decision 016) now keys on `outcome: 'completed'` alone, so an in-app
  completion still shows the handoff and no system banner.
- Bundles already in the field read `data.entryId` and ignore a tap without one: the app opens
  where it was, with no navigation and no error. While such a bundle is in the foreground a
  completion push now shows its generic banner, since its suppression needed the id. JS only, so
  OTA-safe, but it reaches devices with store build 100 (GOO-816).

## 2026-09-30 — Sentry events carry no journal content (GOO-865)

- `beforeSend` and `beforeBreadcrumb` now scrub every event and breadcrumb through
  `src/services/sentryScrub.ts` (GOO-666 finding E5). A PostgREST `details`/`hint` suffix on an
  exception value keeps its code and loses the rest, since `details` quotes the failing row. Any
  `extra`, context or breadcrumb key on the content denylist (transcripts, summaries, prompts,
  questions and answers, letters and addressees, part and person names and descriptions, bodies,
  `details`, `hint`) becomes `[Filtered]`, and `extra` and breadcrumb strings stop at 256
  characters. `SENTRY_SAMPLE_RATES` sets traces and profiles to 0.05 (was 1.0) and both replay
  rates to 0. The SDK's default `MobileReplay` is filtered out of the integrations too, since the
  SDK adds it whenever either replay rate is a number, 0 included.
- The denylist also covers `title`, `themes`, `emotions`, `feelings`, `label`, `display_name`,
  plural name lists, `where` and `internal_query`; a bare `name` is filtered everywhere but
  contexts and tags. Quoted fields with any denylisted key are filtered in error text, as are
  Postgres `DETAIL:`/`HINT:` lines. The text patterns are linear (the first version's quoted
  pattern was exponential on a run of backslashes) and scan at most 16 KB of a string. Tags,
  `logentry` and transactions (`beforeSendTransaction`) are scrubbed as well, and both hooks
  fail closed instead of throwing: a breadcrumb that cannot be scrubbed is dropped, an event is
  cut down to its exception types and stacks.
- JS only, so OTA-safe. Native crashes do not pass through `beforeSend`; the Sentry project's
  server-side scrubbers (owner checklist A4) cover them.

## 2026-09-30 — Detail-loader session and error boundary is shared

- The five Supabase detail loaders for entry parts, entry people, part appearances, mention
  appearances and related parts now use `loadForCurrentSessionWithMonitoring`. It preserves their
  existing Sentry tags, rethrows a current-session outage so each screen can offer Retry, and
  returns the established empty result after an account switch. The covered helper prevents those
  coupled rules from drifting across five store methods.

## 2026-09-30 — GoodParts RevenueCat 10.10.2 license notices

- Updated `react-native-purchases` from 10.10.1 to 10.10.2 and its two RevenueCat JS packages
  from 19.2.0 to 19.3.1. Verified both package versions at the upstream 19.3.1 tag; its MIT
  license text and copyright are unchanged. Re-keyed the license sweep and regenerated the
  checked-in acknowledgements.
- Measured with the lockfile-pinned `@expo/fingerprint` 0.20.13: iOS
  `3c55007e0593fa59cd00af818fbcf51c5e10cd7d` (242 sources) →
  `697f86bbf92460c37a049078307ef30afa538917` (242); Android
  `c52c8091ebe3029cdf90226427003712631ad825` (243) →
  `923b75937ff0b0ef788cdeccd097d19c5f01ecd9` (243). Both runtime fingerprints move; ship
  matching iOS and Android store builds before publishing an OTA to this runtime.

## 2026-09-30 — The delete dialog names every app the delete erases (GOO-849)

- `delete_account` deletes the auth user and every row saved to it cascades, but the signed-in
  dialog listed only the GoodParts journal. It now says the Feeling Mindful account and everything
  saved to it goes: GoodParts entries, parts, people and insights, plus any reflections and
  meditation history saved to this account in Shanks Awareness Training or BecomingOne and any
  rituals and completion history saved to it in Simple Rituals. It adds that data those apps keep
  in their own storage is not affected, because the shipped BecomingOne and Simple Rituals builds
  sync to Firebase, which the delete never reaches. The signed-in variant says backup copies are
  erased within six months, as the Consumer Health Data Privacy Policy states. The signed-out
  variant stays short, makes no retention claim, and still names only the journal. Behaviour is
  unchanged.
- The test reads `src/data/account-deletion-scope.json`, generated from the backend manifest, and
  fails when an app there is missing from the dialog, when one of its nouns is not in the same
  clause as its name, or when an app flagged `onlyWhatWasSavedToThisAccount` lacks that qualifier.
- Copy in `src/` only: no fingerprint input moves, so it ships as an OTA.

## 2026-09-30 — OTA source-map artifact hand-off finds dist (GOO-819)

- The first two publishes after GOO-819 (EAS runs `01a0f383`, `01a0f384`) shipped the OTA but
  handed over no artifact: the hook logged `Did not find any paths matching "dist/metadata.json`
  and "Failed to upload other. Ignoring error.", and `upload_sourcemaps` failed at
  `eas/download_artifact` with 404 `EAS_WORKFLOWS_ARTIFACT_NOT_FOUND`, turning each run red.
- Cause: `eas/upload_artifact` resolves `path` from the repo checkout root
  (`/home/expo/workingdir/build`), not the job's working directory (`apps/goodparts`, where
  `eas update` exported `dist`). Fix: the paths are now `apps/goodparts/dist/...`. The script's
  `metadata.json` discovery already accepts any archive layout, so it is unchanged.
- Workflow YAML only: no fingerprint input moves.

## 2026-09-30 — OTA source maps upload to Sentry per platform (GOO-819)

- The production OTA workflow never uploaded source maps. With `upload_sentry_sourcemaps` unset,
  EAS ran its implicit `sentry-expo-upload-sourcemaps dist` step, which failed on every run
  ("Could not fetch '@sentry/react-native' plugin properties from expo config": it looks for a
  plugin named `@sentry/react-native/expo`, app.json registers `@sentry/react-native`) and still
  reported success. It would also have sent both platforms to one project.
- `metro.config.js` now uses `getSentryExpoConfig` from `@sentry/react-native/metro`. Before, the
  `.hbc.map` had a debug ID the `.hbc` never registered, so events carried no `debug_meta` and
  OTA frames resolved by release/dist against the store build's map (wrong lines). Measured: a
  main export fails the new check on both platforms, the branch export passes.
- `publish-production-update.yml`: `upload_sentry_sourcemaps: false`; an `after_update` hook
  uploads `dist/metadata.json` and `dist/_expo/static/js/**` as the `ota-dist` artifact; a new
  `upload_sourcemaps` job (needs `publish_update`, nothing needs it) downloads it and runs
  `scripts/upload-ota-sourcemaps.mjs upload`: ios to `goodparts-ios`, android to
  `goodparts-android`, `--debug-id-reference`, no release/dist. Logic is in
  `scripts/lib/ota-sourcemaps.mjs`, tested by `scripts/ota-sourcemaps.test.mjs` (node:test).
- The hand-off step sets `ignore_error: true`: a failed artifact upload cannot turn a shipped
  publish red (which invites a re-run, i.e. a second production publish); `upload_sourcemaps`
  fails at the download instead. An unreadable `updates_json` only warns (ids are log-only);
  a roll back to embedded still refuses the upload.
- ci.yml (required `ci` job) runs that test file and, after the existing `expo export`, the
  script's `check` mode, so losing debug-ID registration fails the PR.
- No fingerprint movement (iOS `3c55007e0593fa59cd00af818fbcf51c5e10cd7d`, Android
  `c52c8091ebe3029cdf90226427003712631ad825`, before and after), so it ships by OTA. No
  package.json, lockfile or app.json change.
- No symbolicated OTA event can exist before store build 100 (GOO-816). Until then the evidence is
  the `upload_sourcemaps` job log of the first publish after merge.

## 2026-09-30 — Android source maps upload to goodparts-android (GOO-498)

- `plugins/withSentryAndroidProject.js` (new), registered in `app.json` after
  `@sentry/react-native` with `{ "project": "goodparts-android" }`, rewrites `defaults.project`
  in the generated `android/sentry.properties`. The Sentry plugin writes one project into both
  platforms, so Android release bundles had been uploading their source maps to `goodparts-ios`
  while their events went to `goodparts-android`. iOS keeps `goodparts-ios`; URL, org and the
  `SENTRY_AUTH_TOKEN` fallback are untouched. It is a finalized mod because dangerous mods run
  last-registered-first and Sentry writes the file from one.
- Verified by `expo prebuild --clean` into a scratch copy: `android/sentry.properties` reads
  `defaults.project=goodparts-android`, `ios/sentry.properties` reads `goodparts-ios`.
- `src/__tests__/sentrySourceMapProjectContract.test.ts` (new) holds the plugin order and both
  projects, and tests the rewrite against the Sentry plugin's exact output.
- Native change: the Expo fingerprint moves on both platforms (iOS
  `b44c6995…` → `3c55007e…`, Android `bc2f8f05…` → `c52c8091…`; the new plugin file and
  `expoConfig`). It cannot go out as an OTA and ships with store build 100 (GOO-816).

## 2026-09-30 — Ask your journal is on (GOO-788 follow-up)

- `ASK_JOURNAL_ENABLED` is now `true`: the recall-answer edge function is deployed to prod, so the
  journal row and the `/ask` route open. Ships with store build 100 (GOO-816).

## 2026-09-30 — Ask your journal: the cited answer screen and its answer path (GOO-788)

- `backend/supabase/functions/recall-answer/` (new edge function) composes a short answer from
  the evidence the app selected. It checks the caller (and the expected-caller header), refuses
  a malformed request as `invalid_input`, refuses a withdrawn account, and re-checks every id in
  the table for its claimed kind as the caller: completed entries with a summary and an allowed
  provenance, non-exile parts, and mentions whose kind matches. Fewer than two surviving entries
  is `thin`. A hard daily cap (30, `rate_limits` bucket `recall`, compare-and-swap, fails closed)
  is reserved before the model call. The gateway call carries ZDR and the provider allowlist,
  runs under one 22-second deadline, and records an `llm_calls` row with no text. The answer is
  checked again on the server: empty is `thin`, and an out-of-set cite, no entry cite, an overlong
  text or a link, email or phone number is `ungrounded`. Nothing the user wrote is logged.
- `backend/supabase/manifests/recall-contract.json` (new) is generated into the app and the
  function; the app, function and worker tests hold their constants to it.
- `src/services/recallOutcome.ts`: `invalid_input` is now its own `invalid_question` outcome and
  `rate_limited` its own outcome, neither retried; `ungrounded` is `failed` without a retry.
  `recallCopy.ts` gains their lines and the screen's copy.
- New pure modules, fully tested: `recallCandidates.ts` (store records to candidates, roster and
  entry texts; exiles withheld from candidates, kept on the roster), `recallRequest.ts`,
  `recallAskClock.ts` (the cooldown's last ask, in module memory, cleared with the account),
  `recallView.ts` (no answer without an entry chip) and `components/recall/recallCitations.ts`.
  `recallClient.ts` invokes the function with a 30-second timer.
- `app/ask.tsx` and `AskJournalScreen`: one question, the answer as plain text, citation links
  to `/entry`, `/part` and `/mention`, a retry only where nothing was answered, and the crisis
  resources on `support` (`CrisisResourcesPanel`, split out of `CrisisResourcesCard`). No share,
  copy, count or history. A home row sits under the self-finding row.
- Review fixes: an answer may never name an EXILE part, even when a cited entry names it (the
  roster marks exiles `withheld`; the server reads the caller's exile names and refuses such an
  answer as `ungrounded`). Only an ask that composed an answer holds the cooldown
  (`holdsCooldown`), so a rephrase after `invalid_question` or `thin` goes straight out, and the
  cooldown line no longer mentions an answer. A cooldown or empty-question refusal keeps an answer
  on screen and shows under it (`viewAfterPreflight`). A compose that answers nothing gives its
  quota slot back; a lost compare-and-swap is `lookup_failed`, not the daily cap. The
  `invalid_question` line no longer blames the wording. An answer whose entries left the device
  has its own line (`sourceGone`). The citation chips' spoken labels live in `RECALL_COPY`, and
  the question field is multiline.
- Both are behind `ASK_JOURNAL_ENABLED = false`: this OTA reaches installed builds at once and the
  function is deployed by hand. Flip it in a follow-up after the deploy, before build 100.

## 2026-09-30 — Write an unsent letter, and find it in the journal (GOO-787)

Home has a new quiet row, "Write an unsent letter", under the self-finding practice. Part detail and person detail each gain a "Write a letter" pill beside Reflect and Visit. The pill opens the letter already addressed to that part or person. The flow (`app/letter.tsx`) has three steps. First the user picks who the letter is to: to one of their parts, from one of their parts, to someone in their life, to their past self or to their future self. Next they pick the part from their roster (a part named Self is never offered, per decision 017, and neither is an exile, since the picker reads no go-deeper consent: `roleOpenWithoutConsent`, now shared with the self-finding handoff, leaves it out as to and as from, and only the part detail's own link reaches a letter to or from one), or pick the person from their roster or type a name of up to 120 characters. A letter to oneself skips this step. Last, they type the letter or say it out loud. Every addressee goes through `validateUnsentLetterAddressee` (GOO-782) and must still be on the roster before Continue, Save or Record will act.

A typed letter goes through the journal's own `addEntry` with its addressee and a client key minted when the screen opened, so it reaches `submit_letter_entry` (GOO-786). Save waits for the server's five-word minimum. A retry resends the frozen letter. A refused addressee or too few words unlocks the draft, the trial and daily-limit lines are the journal's own, and a used-up trial opens the paywall. A recorded letter is an ordinary take started with the addressee and a letter-only prompt key, so the recording sheet echoes who it is to. The letter is done when that key's take reports saved, and a failed save offers Record again. Nothing is written before Save or before the take stops. Leaving with typed words asks first and drops them. An account switch restarts the screen, as the Visit does.

The first step says the letter stays in the journal. It does not promise that nobody else reads it: the reflection model reads it, and so does a connected ChatGPT through the MCP server's entry reads.

Once saved, the letter offers a Visit only for a letter to or from a part the store still holds (the GOO-601 path through `VisitButton`, which keeps its own depth gate). Otherwise it ends with the way home. No count, streak or score appears anywhere.

The journal now reads letters back. `ENTRIES_SELECT` names the four `letter_*` columns and retries without them on a 42703 that names one (`isMissingLetterColumnError`), so the journal never blanks. `rowToEntry` sets `entry.letter` only for a known kind. The feed card and entry detail show "Unsent letter · To …" by the live roster name, falling back to the stored snapshot. Entry detail's menu for a letter is copy-only: `ContentMenu` has a new `shareable` prop that drops the Share row and says "copy" in the trigger's label. Part and person detail list their letters under "Letters" (`src/supabase/journalLetters.ts`), as rows only, each opening its entry.

`src/__tests__/letterNoSendContract.test.ts` scans the flow's sources for any share, link-out, mail or SMS path, and `letterCopy.test.ts` keeps send, share, recipient, digits and Self out of the copy. Together they are the issue's UI audit in CI. No migration and no dependency or `app.json` change: the change is JS-only and OTA-safe, but it reaches users only with build 100 (GOO-816).

Review follow-up. A recorded letter whose addressee the server refuses is no longer saved as a plain take behind the user's back, which replaces GOO-786's drop-and-requeue: the drain drops the addressee durably and leaves the take on its card with `LETTER_COPY.failedRecordingAddressee`, and it is saved as a journal entry on the user's Retry or, since startup hydration requeues every persisted job whose WAV survives, on the next launch, audio kept either way. A recorded letter's done state no longer claims a saved letter before the server has taken its addressee: it reads "Recording saved" (`LETTER_COPY.savedRecordedTitle`) and says the take becomes a letter once transcribed, and that its journal card will say so if who it's to is gone; a typed letter, which the server has acknowledged, keeps "Letter saved". iOS swipe-back and Android's back button now meet the same leave prompt as the on-screen Back while typed words are unsaved (`useLetterLeaveGuard`, over expo-router's `usePreventRemove`). A letter whose reload timed out keeps its letter on the placeholder entry (`placeholderLetter`), so its feed tag shows at once and entry detail stays copy-only. "Letters" lists only letters the journal has loaded (`openableLetterRows`), since entry detail has no single-entry read and an older one opened to "Entry not found". Part detail offers no "Write a letter" on a part named Self.

## 2026-09-30 — Grounded recall refuses thin data and shows failures (GOO-789)

- `src/services/recallAnswerGate.ts` (new, pure) gates a composed recall answer and fails closed.
  It refuses a thin selection whatever the answer holds. It rejects the whole answer, never
  stripping a cite, when the answer is malformed, cites nothing, cites anything outside the
  selection, cites only derived records (no entry), or names a roster part, person or situation
  that is not held. A name matches in any case, with a plural or possessive `s`/`es`, in NFC or
  NFD; a roster item is held when it is in the evidence or named in a cited entry's text. A
  capitalised "<Name> part" that no held part carries is rejected too, so an invented part off
  the roster is caught. Cite ids come back deduped in first-seen order.
- `src/services/recallOutcome.ts` (new, pure) maps an ask to one outcome: `answered`, `thin`,
  `failed { canRetry }`, `cooldown`, `empty_question`, `withdrawn` or `support`. Crisis language
  in the question is checked first and gives `support`, and an answer that itself carries crisis
  language gives `support` too. A missing result, a thrown error of any shape, a reply that is
  not an answer (null, an unknown reason) and a `lookup_failed` or `invalid_input` reply are
  `failed` with a retry, never an empty answer. An answer that fails the gate is `failed`
  without one. A `thin` reply from the server is `thin`. Thin and failed never merge.
  `recallPreflight` says before any network call whether to fetch, so a crisis, empty, cooling
  down or thin ask never reaches the model.
- `src/components/recall/recallCopy.ts` (new) holds the refuse copy, one distinct line per
  outcome. `recallCopy.test.ts` enforces the rules: nothing clinical or overconfident, no
  digits (018), curly apostrophes, and no gestures in hints.
- `recallPrivacy.test.ts` (new) reads the recall sources (`services/recall*.ts`,
  `groundedRecall.ts`, `components/recall/`, and any `app/` route whose path names recall or
  ask) and fails on any import of `ContentMenu`, `contentActions`, React Native's `Share` or
  `Clipboard`, `expo-sharing`, `expo-clipboard`, `@react-native-clipboard`, `expo-file-system`,
  `expo-print`, Sentry or PostHog, and on a `.Share`, `.Clipboard` or `selectable` use in the
  body. This makes "no share or export on Q&A in v1" a CI check.
- `groundedRecall.ts` splits words the same way as the gate: NFC first, combining marks kept.
- The worker gains `readRecallEvidence` (backend `worker/src/recallEvidence.ts`). It is a tagged
  evidence read (provenance allowlist, `enriched` only, `withdrawn` and `lookup_failed` kept
  apart from an empty result, and `thin` when fewer than two entries sit within its distance
  floor), with unit and integration tests. It has no caller until the answer path lands.
- Decision 031 records the outcome union, the fail-closed rules, the refuse copy, the privacy
  boundary (no share, no stored Q&A, no Q&A text in logs or analytics) and the provenance
  allowlist. No migration; `src/` and `context/` only, so this is OTA-safe.

## 2026-09-30 — Unsent letters carry their addressee to the server (GOO-786)

- A take can now carry an unsent letter's addressee (`BeginRecordOptions.addressee`), captured at
  start and persisted on the transcription job beside the subject. It is submitted through the
  new `submit_letter_entry` / `submit_audio_letter_entry` RPCs (`letterRpcArgs.ts`). A take with
  no addressee sends exactly the request it sent before. No screen sets an addressee yet: the
  compose flow is GOO-787.
- The drain re-validates a stored addressee (`addresseeForJob`) and submits anything invalid, or
  a roster id that is not a uuid, as a plain take. When the server refuses the addressee (the
  five `letter_*` codes), the addressee is dropped durably and the take goes straight back to
  the queue to save without it. The uploaded audio is kept. Against a database without the letter
  RPCs (PGRST202/42883), the submit falls back to the plain RPC. The Firebase fallback drops the
  addressee, as it drops the subject.
- The validator refuses an addressee name over the server's 120-character bound
  (`MAX_ADDRESSEE_NAME_CHARS`, code points), so the compose UI can say so instead of the drain
  quietly saving a plain take.
- All changes are in `src/`. `package.json`, the lockfile and `app.json` are untouched, so the
  fingerprint does not move and this ships over the air.

## 2026-09-29 — Finish the SDK 57 patch alignment (GOO-790)

- Move to the versions expo 57.0.26's `bundledNativeModules.json` pins. React Native and
  `@react-native/jest-preset` go to 0.86.3, and `jest-expo` stays an exact pin, now `57.0.5`,
  for the reason GOO-564 gives. Expo goes to ~57.0.26, with @expo/ui, expo-background-fetch,
  expo-build-properties, expo-constants, expo-document-picker, expo-linking, expo-notifications,
  expo-router, expo-sharing, expo-task-manager, expo-updates and expo-widgets on their SDK patches.
  TypeScript stays ~6.0.3. `expo install --check` reports nothing outdated, and the `deps` gate
  finds nothing misaligned against main's expo 57.0.24 baseline. The optional
  react-native-purchases and posthog-react-native ride-alongs were left out.
- React Native 0.86.3 brings Hermes 250829098.0.17. That is the bump for the Hermes V1 memory
  regression the SDK 57 changelog warns about in apps importing reanimated or worklets, and this
  app imports both. The release also fixes a use-after-free in
  EventEmitter.cpp, Modal parentNode propagation, a getInitialURL
  ConcurrentModificationException and custom-font fontWeight.
- Refresh ten build and dev tools in the lockfile only: @xmldom/xmldom, brace-expansion,
  browserslist, baseline-browser-mapping, js-yaml, fast-uri, hono, ip-address, qs and
  update-browserslist-db. They were updated by name, not with `npm audit fix`, which would also
  move expo and expo-router within their ranges. 18 lock entries move and package.json does not.
  `npm audit --package-lock-only` drops from 13 findings to 4: decode-uri-component,
  query-string, expo-router and image-size.
- Re-key the licence sweep to the installed versions. @expo/ui 57.0.21, expo-router 57.0.24
  and expo-updates 57.0.24 point at their npm gitHead `ad1efa3f`. hermes-compiler
  250829098.0.17 points at `3477757e`. Nine @react-native/* captures move to v0.86.3, and six
  0.86.2 duplicates are retired. Each ref was fetched along with a package.json version check,
  and the texts and holders are unchanged. Notices cover 910 of 920 packages, and the same 10
  as main have no text.
- iOS fingerprint: `69ad1930d0b8d77840ba178829ab63e7386b6587` (241 sources) →
  `b44c6995ed89c0a3400307a3a4127a70eb28b157` (241). Android:
  `473dbbc0f868e07e6c3f39f587bbad9332a1a55b` (242) → `bc2f8f0536c210649860911ba190451539ac4fd0`
  (242). Both were measured per platform with the installed `@expo/fingerprint` 0.20.13, on main
  and on this branch. The resulting pair is the state to compare builds against. **New store
  builds are required on both platforms.** Native packages move, and every lockfile version feeds
  the `bundled-license-notices` extraSource, so even the lockfile-only refresh would have moved
  the runtime version. Submit both store builds before any OTA targets the new runtime.
- Expo check, deps gate, typecheck, 5,748 tests at 100% coverage, both Metro exports, the licence
  gate and both notices checks all pass. Still pending: a device smoke on iOS and Android
  covering recording, transcription and save, notifications, a cold-start deep link, modals and
  bottom sheets, and background fetch.

## 2026-09-29 — Journal-refugee export parsers: Rosebud, Day One, Reflection (GOO-781)

- `src/services/journalImport/` turns a picked export file (text or UTF-8 bytes, no I/O) into
  seed entry units `{ text, occurredAt, sourceFormat, parseWarnings }` through one entry point,
  `parseJournalExport`. v1 reads Day One's JSON (the `.json` inside its zip), Reflection's CSV,
  and Rosebud's Markdown export. Nothing imports it yet. The Day-Zero review step
  (GOO-621 / GOO-784) will.
- Success always carries at least one entry. Empty input, invalid UTF-8, unreadable or cut-off
  JSON, a CSV cut off before its first row, an unrecognised structure, and a file that yields
  no entry are all structured failures, never `{ ok: true, entries: [] }`. A CSV cut off
  mid-row keeps its complete rows and says `truncated_tail_dropped`. Skipped entries (empty,
  photo-only, malformed rows) are listed as result warnings.
- `occurredAt` is always a UTC instant the import RPC accepts (decision 017): a date alone is
  placed at local noon (`time_assumed`), a zone-less time is read at the device offset the
  caller passes (`timezone_assumed`), and a date before 2000 or after now is dropped to undated
  (`date_out_of_range`) rather than letting the RPC refuse the whole batch. Undated entries
  stay, with `occurredAt: null`. That one offset applies to every date, so a zone-less time
  from across a DST change is an hour off and can move a late-night entry to the next day.
- Rosebud is a guided chat, so turns labelled as Rosebud's are dropped before anything reaches
  the analyzer (decision 017's user-turns-only rule) and the entry says
  `assistant_turns_removed`. When only Rosebud's turns are labelled, its turn ends at the next
  blank line, so the writer's unlabelled replies are kept. Only headings and `Date:` lines
  start a Rosebud entry; a date or a long number alone in the body stays the writer's text.
  Rosebud's layout is not published. Reflection's import CSV schema is, and the parser assumes
  its export uses the same columns. Each parser's header comment records what it assumes.
- Bad input never throws: a numeric HTML entity that names no character stays as written, a
  stray quote inside an unquoted CSV field is literal, and Day One JSON is `truncated` only
  when closing what it left open would make it parse (otherwise `malformed`).
- The CSV reader is in-repo rather than a dependency, so the lockfile and the Expo fingerprint
  are unchanged. Pure JS under `src/`: OTA-safe.

## 2026-09-29 — Grounded recall retrieval and gates (GOO-783)

- Added `src/services/groundedRecall.ts`, the pure half of "ask your journal" (GOO-650). It scores
  candidate entries, parts, people and situations against a question's content words, orders them
  by score and then id, and copies cite ids only from the candidates passed in. It never builds an
  id.
- Gates: an empty or whitespace question is an error, and a second ask inside
  `RECALL_COOLDOWN_MS` is refused, using a `now` the caller passes in. Fewer than
  `RECALL_MIN_ENTRY_EVIDENCE` matched completed entries gives a `thin` verdict with no evidence
  and an empty cite list. Only entries whose status `STATUS_TO_STATE` maps to `done` (`enriched`)
  count, so a take that is still live or partial is never evidence. Candidates are deduped by id
  and the first occurrence wins.
- A candidate counts as evidence only when it contains at least `RECALL_MIN_TERM_COVERAGE` of
  the question's content words, and the framing words of a recall question ("feel", "remember",
  "think", "this week") are stopwords, so two entries that share only "feel" with "How do I feel
  about my sister?" give `thin`. The evidence cap always keeps the best
  `RECALL_MIN_ENTRY_EVIDENCE` entries, so higher-scoring parts or people cannot push out the
  entries the verdict rests on and leave an answer cited only to derived records.
- Candidates are checked at runtime because they come from database rows: a non-string question
  is `empty_question`, a non-array candidate list is empty, and a candidate that is malformed or
  whose kind is outside `RECALL_CANDIDATE_KINDS` is dropped and never cited. An entry may carry
  its live pipeline `liveStatus`, which wins over the stored status as in
  `firstCompletionHandoff`, so an entry being re-analysed is not evidence.
- Answer composition is not part of this change. Tests are in
  `src/services/__tests__/groundedRecall.test.ts` and cover the module at 100%.

## 2026-09-29 — Unsent letters: addressee validation helper (GOO-782)

- Added `src/services/unsentLetterAddressee.ts`, the pure boundary check for an unsent letter's
  addressee (parent GOO-741). Five kinds: `to_part` and `from_part` take a roster `partId` or a
  `pendingPartName` suggestion; `to_person` takes a roster `personId` XOR a free-text
  `personName`; `to_self_past` and `to_self_future` take nothing. Strings are trimmed and
  whitespace-only values rejected; the result is a typed, frozen ok/error union.
- Self is not a part (decision 017): Self has no part row, so no roster `partId` can name it;
  the GOO-786/787 callers must resolve `partId` against the user's own parts roster. As a
  defensive backstop against hand-built payloads, the literal `self` id and a pending
  suggestion that names Self (compared letters-only: `Myself`, `Self.`, `"Self"`) are rejected.
  A past/future-self letter is its own kind with no part identity.
- A key whose value is `undefined` counts as absent for the addressee fields, matching the
  type; a delivery or unknown key is rejected even when undefined.
- Letters are never sent. The type has no delivery field, and at runtime any send, share,
  recipient, email, phone, SMS, notify or deliver-shaped key is rejected before anything else,
  as is every other unknown key. No UI or persistence yet; GOO-786 and GOO-787 consume it.

## 2026-09-29 — Recording starts share one dispatch boundary

- `RecordingProvider` now sends both an ordinary mic tap and a cloud-consent-resumed take through
  one dispatch sequence. Prompt attribution, card-outcome reset, haptic mode, callback timing and
  native-start cleanup therefore cannot diverge between those two routes.

## 2026-09-29 — Share full journal-load success transition

- `journalLoadUpdate.ts` now owns the ordered success-state transition shared by the Supabase and
  Firestore `loadAll` paths. Both backends continue to reset pagination, honor the load sequencer,
  and preserve their existing account-data behavior; the focused helper is 100%-covered.

## 2026-09-29 — Share insight schema fallback

- The insights list and detail readers now use one compatibility path for independently deployed
  schema versions: omit `detail_body` first, then unresolved joins, while preserving every other
  PostgREST error. Their queries, response mapping, and existing 100%-covered fallback cases are unchanged.

## 2026-09-28 — Transcription startup/resume extracted from recording

- Moved `ensureTranscriptionStartup`, the one-time launch sweep, and
  `resumeTranscriptionForSession` into `recordingTranscriptionStartup.ts`, matching the earlier
  split of merged take-owner persistence. `recording.ts` still re-exports the resume entry point
  for RecordingProvider; live capture lifecycle is unchanged.

## 2026-09-29 — Live-take lifecycle policy separated

- Moved the pure duration, AppState interruption, deadline, and audio-focus rules out of
  `recordingUtils.ts` into `recordingTakeLifecycle.ts`. Native wiring continues to use the same
  exports, so the 30-minute cap, Android grace period, and interruption behavior are unchanged;
  the existing 100%-covered assertions now exercise the focused policy module directly.

## 2026-09-28 — Whisper model download stages separated

- `whisperModel.ts` now names the completed-cache, destination preparation, disk-admission, and
  bounded-retry stages separately. The existing model validation, retained-range, cleanup, and
  stable error-copy behavior remains unchanged under the full coverage suite.

## 2026-09-28 — Isolate Whisper native-context initialization

- `whisperModel.ts` now keeps the public single-flight cache wrapper separate from the native
  preparation sequence: waiting for a prior teardown, loading the validated model, retrying native
  startup, and rejecting an invalid native context. The shared context and in-flight slots remain
  owned by `ensureContext`, so concurrent callers and release behavior are unchanged.

## 2026-09-28 — Transcription queue ownership rules separated

- Moved the queue's account ownership, legacy adoption, and proven-merge re-stamping rules into
  `transcriptionQueueOwnership.ts`. The FIFO module continues to re-export the existing API, so
  recording and drain callers keep their contracts while queue mechanics no longer carry account
  lifecycle logic. The existing 100%-covered ownership assertions now import the focused module
  directly; persisted-job behavior is unchanged.

## 2026-09-27 — PostHog v1 taxonomy and RevenueCat identity alignment (GOO-775)

- Added decision `030-posthog-v1-taxonomy-and-identity-alignment.md` as the canonical GoodParts
  PostHog v1 taxonomy record: exactly eight snake_case funnel events, each with finite
  event-specific properties, and Hermes's metrics naming cited as non-binding reference only.
- `src/services/posthogEvents.ts` now owns the typed event list and allowed values, and
  `src/services/posthogCapture.ts` validates against that per-event schema while still refusing
  transcript / journal / part / reflection style keys.
- PostHog identity now follows the same app uid RevenueCat uses. `src/services/posthogIdentity.ts`
  plans alias-vs-identify-vs-reset, `src/services/posthog.ts` exposes the shared sync entry point,
  and `src/revenuecat/provider.tsx` applies it alongside RevenueCat `logIn` / `logOut` across
  anonymous bootstrap, claim-to-existing-account, and sign-out.
- Added focused tests for the taxonomy and identity rules in
  `src/services/__tests__/posthogCapture.test.ts`, `posthog.test.ts`, `posthogIdentity.test.ts`,
  and `src/revenuecat/__tests__/providerIdentity.test.tsx`.
- Anonymous PostHog aliasing waits on the identity queue, and the reset runs again when auth
  loading finishes. A permanent session that is not a claim logs out an anonymous RevenueCat
  customer before `logIn`. A restore abandoned because the session changed is not reported.
- A claim identifies the permanent PostHog id before aliasing the anonymous one, so the merge
  attaches the anonymous history to the permanent person. Initialize keeps its spinner up when
  it adopts a different account, instead of painting the cleared journal first.

## 2026-09-27 — Detail loaders share their session-return guard

- `loadForCurrentSession` now owns the common result-or-empty branch used by entry parts,
  entry people, appearances and related-parts loaders. Their backend calls and failure reporting
  are unchanged; a session swap still drops the result before a detail screen can render it.

## 2026-09-27 — PostHog v1 lands with replay off and content-safe capture (GOO-773)

- Added `posthog-react-native` to GoodParts for the next native binary and wired cold-start
  initialisation through `src/services/posthog.ts`. Missing `EXPO_PUBLIC_POSTHOG_API_KEY` or
  `EXPO_PUBLIC_POSTHOG_HOST` leaves the SDK disabled instead of crashing launch.
- Session replay is hard-off in code (`enableSessionReplay: false`) and asserted by a pure test
  that rejects replay-enabled fixtures plus a root-layout contract test that pins the boot call.
- Analytics capture is now explicit and allowlisted. `src/services/posthogCapture.ts` accepts only
  low-sensitivity operational fields and refuses transcript/journal/part/reflection-style keys.
- Added `docs/metrics/README.md` as the in-repo privacy note for env placeholders, ATT posture,
  and the reminder that App Store privacy-label work stays in GOO-778.

## 2026-09-27 — Remove unused Eyes-closed session state machine

- The live recording hooks are the sole Eyes-closed lifecycle implementation. Removed the
  unreachable duplicate state machine and its isolated tests; the shared mode type now lives
  beside those hooks. Recording behavior and its production lifecycle coverage are unchanged.

## 2026-09-26 — Durable transcription startup rules separated

- `transcriptionQueueStartup.ts` now owns the pure rehydration, stale-WAV-path recovery, and
  fail-closed cleanup planning used only at startup. `transcriptionQueue.ts` remains the runtime
  FIFO and ownership reducer, so a recording's destructive recovery rules no longer sit beside
  its live worker transitions. Existing 100%-covered recovery tests moved with their exports;
  behavior and the persistence format are unchanged.

## 2026-09-26 — Re-attribute anonymous purchases after sign-in

- After a successful anonymous journal claim, the app syncs RevenueCat purchases under the
  permanent account so an anonymous subscription follows the account across renewals. A sync
  without an active entitlement is reported separately rather than treated as a sign-in failure.
- If claim redemption succeeds during bootstrap recovery after a lost RPC response, that path now
  triggers the same best-effort RevenueCat sync.
- The reconciliation is bounded and runs after the merge gate is released; interrupted bootstrap
  retries preserve their purchase-sync callback instead of losing it.
- Failed or timed-out post-claim sync clears cached entitlement state for the still-current auth
  session; an older same-UID session cannot clear newer state.

## 2026-09-26 — expo-document-picker ships in build 99, ahead of the import screen (GOO-621)

- `expo-document-picker` `~57.0.2`, the SDK 57 pin, installed with `npx expo install`. Nothing
  imports it yet. GOO-621's Day-Zero import screen will use it for the file picker, and its
  server side is already live.
- It is a native module, so it moves the Expo fingerprint. Landing it with build 99 (alongside
  #604 and #571, which move the fingerprint too) lets the import screen ship to build 99 by OTA
  later instead of waiting for build 100. From this merge on, OTAs from main reach build 99, not
  build 98.
- No config plugin in `app.json`: the iOS document picker needs no permission string, and the
  plugin's only option is the iCloud container entitlement, which the import does not use.

## 2026-09-26 — Self-Finding: an optional Visit with a part after the practice (GOO-707)

- Once a practice is saved, the saved panel offers "Visit a part next": the five parts seen most
  recently, each a pill that opens that part's Visit (`/visit/[partId]`, GOO-609). "Back home"
  stays under it and ends the practice as before. Nothing is chosen for the user.
- No exile is offered. An exile's one Visit prompt turns toward the hurt and needs its go-deeper
  consent, which the practice never reads, so part detail stays the only door to it. Every other
  role has a prompt a Visit may ask without consent. The rule is `handoffParts`
  (`selfFindingHandoffParts.ts`), and it asks `visitPromptChoice` with no grant rather than
  listing roles, so it follows the prompt library. The Visit still reads the part's own consent
  when it opens, as it does from part detail.
- A note that reads as crisis offers no Visit: the saved panel shows the crisis resources
  (GOO-760) and nothing that suggests more inner work.
- The Visit replaces the practice on the stack, so leaving it goes where leaving the practice
  would have. App only: no migration and no new RPC.

## 2026-09-26 — Self-Finding: a short written practice before recording (GOO-706)

- Home has a quiet row under "Or just speak freely", "Find some calm first", which opens a new
  screen at `/self-finding`. It shows one question from the seven self-finding prompts at a time,
  "Another prompt" to rotate, and "I’m done" to close with an optional word (curiosity, calm or
  mixed, stored as the label exactly as written) and an optional note. Save makes one
  `create_visit` call of kind `self_finding`, with no part and no stance, because Self is not a
  part (decision 017). The RPCs already accepted this shape.
- Nothing is written before Save, so leaving at any point discards the practice. The save follows
  the part Visit's rules and reuses its state machine, refusal mapping and save bar: a failed
  payload is frozen and a retry resends it under the same client key, and only a clock refusal
  re-times it. `visitFooter` now takes its copy as a parameter, so the practice speaks its own
  words through the same states.
- The first prompt comes from the hour the screen opened, so it is on screen at once and never
  swaps when a read lands. Practices in different hours start on different prompts, and one
  opened at the same time each day visits all seven within a week.
- Recent practices show as a date and the chosen word, the last five, with no count, total or
  streak (decision 018) and no note. `listSelfFindingVisits` asks `list_visits` for
  `p_kind: 'self_finding'` and `p_limit: 5` (backend `20260926000011`), so part Visits cannot
  crowd the practices out of the window. The migration applies to production on merge, before
  the OTA carrying this screen publishes. If it has not applied, the call fails as a missing
  function (`PGRST202`/`42883`, `isMissingRpcError`) and the list is `unavailable`: the screen
  hides it rather than showing a wrong one, one Sentry warning per load records it, and saving a
  practice still works. There is no unfiltered fallback, because newer part Visits could crowd
  every practice out of any window (PR review).
- A sign-out and the sign-in after it now restart the practice and the part Visit, as a direct
  account switch did (PR review). The screens keyed their restart on "the previous uid was
  null", which also matched null → u2 after u1 → null, so the signed-out draft, start time and
  client key carried into the next account. `visitAccountEpoch` exempts only the first account
  the store hydrates.
- A note that reads as crisis gets the reviewed crisis resources once it is sent, and on the
  saved panel (GOO-760). The row is hidden, and the screen says the practice is unavailable, on
  the Firebase fallback. The microphone contract test now scans the practice's files as well.

## 2026-09-26 — A take refused while a purchase reaches the server waits for it (GOO-764)

- The backend half of GOO-764 makes the free-trial gate refuse an account whose
  `subscription_status` is NULL. A first-time buyer's status stays NULL until RevenueCat's webhook
  reaches the worker, seconds normally and minutes on a retried delivery, while the app unlocks at
  once from the SDK's `isPro` (decision 007). A take admitted in between is refused with
  `trial_exhausted`, and the app was written to answer that with the paywall and a failed card,
  asking someone who has just paid to pay again.
- `services/purchaseSyncAdmission.ts` now decides. Refused while the device holds the entitlement,
  the take stays in the drain: no paywall, and the same admit tried again after 2, 5, 10 and 20
  seconds (37 in all, under a minute because the drain holds its one worker for it). The admit is
  idempotent on the client key and the object path, and is itself the server read between tries.
  Still refused after that, the take fails with `PURCHASE_UNCONFIRMED_MESSAGE` ("Your purchase is
  still being confirmed…") and Retry, and is reported to Sentry. With no entitlement, the paywall
  opens as before. `RecordingProvider`'s `saveEntry` and `submitAudioEntry` both run through it.
- "Holds the entitlement" is asked of RevenueCat afresh at the first refusal. `isPro` is the SDK's
  cached customer info, which `RevenueCatProvider` refreshes only at launch, sign-in, purchase,
  restore and on the Settings tab, so a subscription that lapsed or was transferred away can still
  read as held, and trusting it would walk that user through every wait to "still being confirmed"
  instead of the paywall. The provider's new `refreshEntitlement` drops the SDK's cache, fetches
  through the same refresh path (which updates `isPro`), and answers; the later refusals read
  `isPro` through a ref, so a purchase that lands while a take is in the drain counts. Only when
  RevenueCat cannot be asked does the cached answer decide.
- A long take that ends on `PURCHASE_UNCONFIRMED_MESSAGE` no longer leaves its upload behind. Retry
  uploads the WAV afresh, so the kept object was orphaned in `entry-audio`, and Discard never
  removed it. `PurchaseUnconfirmedError` now carries the refusal it ended on as its `cause`, and
  `shouldDiscardUploadedAudio` deletes the object on its strength: the gate raises
  `trial_exhausted` only where no entry references the object. The WAV stays on the device.
- A take in the wait can be discarded, since Retry puts a failed take back in it, and the wait
  ignored that. `discardTranscription` aborts the worker's signal and waits for the worker to let
  go before deleting, so the discard sat out the rest of the 37 seconds, and the loop then admitted
  the take again: an entry for a recording the user had thrown away. `admitWhilePurchaseSyncs` now
  takes the take's discard signal, which `RecordingProvider` reads with the new `workerJobSignal`
  (`transcriptionDrain/workerControl.ts`). Its abort ends the wait, and the first refusal's
  RevenueCat read, which nothing in the app bounds. The loop checks it at each trial refusal,
  before and after that read, and before each re-admit, so a take discarded while an admit or the
  read was in flight never opens the paywall. It throws `PurchaseSyncCancelledError`, which the
  drain lets go like the transcriber's `TranscribeCancelledError`: `handleTranscriptionFailure`
  finds the discard in flight first, so no card, no Sentry event, no paywall. The discard deletes
  the WAV and the record but never a long take's Storage object, so `shouldDiscardUploadedAudio`
  frees the Retry's upload once, on the refusal the error carries. Pinned for both paths in
  `RecordingProviderPurchaseSync.test.tsx` and in `purchaseSyncAdmission.test.ts`.
- The refusal was never recognised on the Supabase path. Both admits throw through
  `fromPostgrestError`, which renders `trial_exhausted [code=P0001]`, and `isTrialExhaustedError`
  and `isExpectedGateRejection` compared the bare code. So the paywall never opened on a server
  refusal, the failed card showed that token, the drain reported an expected gate to Sentry, and a
  long take's upload was kept. Both now strip the detail block first, with
  `withoutPostgrestDetail` moved from `audioCleanupPolicy.ts` to `utils/errors.ts`. The same fix
  reaches `daily_quota_exceeded`, which subscribers hit too at 50 a day, so the gate copy is now
  chosen per code: `gateRejectionMessage` in `data/trial.ts` gives `SAVE_GATE_MESSAGE` for the
  trial and `DAILY_LIMIT_MESSAGE` ("You've reached today's limit of 50 entries…") for the cap,
  never "out of free entries". Both constants now live in `recordingFlowMessages.ts`.
- `RecordingProviderPurchaseSync.test.tsx` drives a queued short and long take through the real
  drain into the provider: admitted after the server flips, failed with the purchase copy and the
  long take's upload deleted after the schedule and then saved by Retry, admitted when the
  purchase lands mid-drain, the paywall at once when RevenueCat no longer confirms a cached
  entitlement, the cached answer when RevenueCat cannot be asked, and the paywall with the gate
  copy and the upload deleted without an entitlement. `src/` only, so the fingerprint is unchanged
  and this ships as an OTA. The worker half (a TRANSFER whose donor was deleted) is in the backend
  changelog.

## 2026-09-26 — The entry card shows the entry's reflection, and calls a summary a summary (GOO-763)

- The entry screen's card was titled "Reflection" but showed analyze's `summary`, a neutral recap
  of what the user just said. It now shows `entries.reflection`, the IFS reflection the worker's
  `reflect-entry` stage writes (backend #626), under "Reflection".
- When an entry has no reflection, the card shows the summary under "Summary". That covers an
  older entry, one with no part to reflect on, and a crisis entry, whose summary is the
  crisis-safe message. `entryReflectionCard` holds that choice.
- `reflection` joins the feed's select and the realtime status select. It maps to
  `analysis.reflection`, and joins the copy/share menu as a generated field, after the transcript.
- Ships by OTA, but only after the column exists in production: selecting an unknown column fails
  the whole query in PostgREST, which would empty the feed.
- The store's `FSEntry.analysis` declares `reflection` and `toFSEntry` carries it by name; it had
  survived only as an untyped extra. The reflection is written after the entry is `enriched`,
  when both pipeline watchers have already unsubscribed and the reload has usually read the row
  first, so an open entry screen stayed on "Summary". For 10 minutes after an entry finishes, the
  screen now runs `watchReflection`: the entry's Realtime UPDATEs plus one seed read, applied to
  the store only when the reflection changed. It runs even when a reflection is already showing,
  and a null reflection clears the card back to the summary, because a reanalysis can replace the
  reflection or remove it. The watcher closes its channel at the window's end instead of when the
  screen unmounts, and a channel that errors, times out or closes falls back to polling the row
  every 4 s until then, as the pipeline watcher does.

## 2026-09-26 — Session Prep marked parked (GOO-762)

- Decision 021 now reads Parked (owner, 2026-09-25): the packet will not be built as specced. It
  records why, links the GOO-602 comment, and states what would reopen it: therapist interviews
  (GOO-399), or users repeatedly asking to share with their therapist.
- `src/services/sessionPrep.ts` stays, unused, with a header saying it is parked. Removing it is the
  owner's call.
- `context/intent/feature-session-prep.md` opens with the same parked notice, so the intent mesh
  no longer reads as scope for GOO-614 (Copilot on #629).

## 2026-09-25 — iOS privacy strings fit for review: a Face ID purpose, no dev-launcher network keys (GOO-673)

- `NSFaceIDUsageDescription` now says what Face ID is for: "GoodParts uses Face ID to unlock your
  journal when App Lock is on." (`expo-local-authentication` plugin, `faceIDPermission`). Build 97
  shipped Expo's generic "Allow GoodParts to use Face ID", which does not meet Guideline 5.1.1.
- `plugins/withoutDevLauncherNetworkKeys.js` removes the Expo Dev Launcher's
  `NSLocalNetworkUsageDescription` and `_expo._tcp` Bonjour service at prebuild for every EAS
  profile that is not a development client. The dev launcher's own release-strip build phase did
  not take effect on EAS: build 97 shipped both. Verified with `expo config --type introspect`:
  production has neither, and development keeps both.
- **Changes the fingerprint on both platforms** (iOS b579a6e8… to 757291cd…, Android 9821d91c… to
  aeebaea8…): the plugin list is a fingerprint input. Merge only immediately before the store
  builds for resubmission; any OTA published after the merge does not reach earlier builds.

## 2026-09-25 — Crisis resources for a Visit note (GOO-760)

- A part Visit's note is free text, and the exile prompt asks what a younger part needs you to
  hear, but only an entry showed the reviewed crisis resources card. Now a saved Visit whose
  note reads as crisis shows the same `CrisisResourcesCard` on the saved panel, ahead of the
  offer to reflect out loud. It also shows as soon as the note is sent, while the save is
  pending or after it fails: the words were written whether or not the network was there.
- Part detail's "Your visits" shows one card when any note it lists reads as crisis, as the
  entry screen shows one for its texts. It is keyed by part, so a failed-open message never
  carries to another part.
- Same component, same lexicon (GOO-665) and the same benign-idiom exclusions. The card decides
  for itself, and nothing is stored, counted or reported. Self-Finding (GOO-706) will reuse this.

## 2026-09-25 — OTA publishing unblocked: the verify job's tests no longer see production env

- No production OTA was published after #521 (2026-09-22). Every `publish-production-update`
  run since failed in `verify`, so `publish_update` was skipped. That covers 60 runs, including
  #612 and #613. EAS injects the project's `EXPO_PUBLIC_*` variables into `verify` although it
  names no `environment`. #523 made `hasCloudConsentForTake` check withdrawals when
  `EXPO_PUBLIC_USE_SUPABASE` is `'true'`, and its tests (`transcriptionPreference`,
  `recordingConsentWait`) do not clear it, so 13 tests failed on EAS and passed in GitHub CI and
  locally.
- The Test step now unsets every `EXPO_PUBLIC_*` variable before `npm run test:ci`. Reproduced
  locally: with `EXPO_PUBLIC_USE_SUPABASE=true`, the same 13 tests fail; under the new command,
  the full suite passes with production-like variables set.
- The first publish after this merge ships everything since #521 to builds on the current
  fingerprint, including GOO-550's sessionless entry count (GOO-660 phase 1), GOO-753 and
  GOO-754. GOO-660 phase 2 (the anon revoke) waits for that bundle.

## 2026-09-25 — Record footer errors: a voice for a model failure, save copy on a failed stop (GOO-754)

- A voice model that fails to prepare after a tap was already answered ("Preparing your voice
  model…") shows its error in the footer, and nothing spoke it: iOS never did, and Android lost
  its footer live region in GOO-732. RecordingProvider now counts a model error that appears
  while the footer shows the model status, and speaks it once through
  `useFailedSaveAnnouncement` (foreground only; left to the reflect modal's live region on
  Android). A tap on a model that has already failed is still answered by the tap's own
  announcement, and is not spoken twice.
- A stop whose native stop or WAV write throws now shows "Could not save your recording. Try
  again." (`SAVE_FAILED_MESSAGE`), not the exception's text or "Transcription failed": nothing
  was transcribed yet. Sentry keeps the exception.
- `messageForAutoStop`'s failure branch was dead (its one caller passed `saved=true`). It is now
  `autoStopHint(reason)`, which returns the hint only.
- Not changed: the consent-decline write failure also lost its Android voice in GOO-732, but it
  cannot happen while the v1 transcription gate is off.
- App code only; ships by OTA.

## 2026-09-25 — A save that fails behind App Lock is shown after unlock (GOO-753)

- iOS, App Lock on: one 'inactive' event locks the app and auto-stops the take, so the lock
  screen never holds the take, and its save settled into the RecordingProvider App Lock had just
  unmounted. A failure was then shown nowhere and spoken by nothing. `useRecordingFlow` now holds
  a failure that settles while its mount is gone (module level, latest only) and hands it to the
  next mount, the provider after unlock: the footer shows the error, the take's card key gets
  the failed outcome, and `useFailedSaveAnnouncement` speaks it once. A save that succeeded, a
  superseded take with no error, and a failure its own mount already showed carry nothing over.
- Android, and iOS for a take the lock screen holds: the lock screen's failure row has no live
  region any more (`InlineError`'s new `liveRegion={false}`), which read a failure that settled
  while the app was away into the background. The lock screen speaks it through
  `useFailedSaveAnnouncement` on both platforms, at once when the app is in the foreground and
  on return when it is not. Before, Android relied on the live region and iOS spoke at once.
- App code only; ships by OTA.

## 2026-09-25 — Crisis lexicon reviewed under the owner path (GOO-665)

- 14 phrases added: euphemisms and methods ("unalive myself", "hang myself"), and passive
  ideation ("never wake up", "tired of being alive", "no point in living").
- `BENIGN_IDIOMS` ("take my life for granted", "kill myself laughing", "die of embarrassment")
  are removed before matching, because since GOO-664 a match also replaces the entry's analysis.
  A real phrase in the same entry still matches, and "I'm not suicidal" still matches (019).
- Owner review, not clinical review. The details, including what was left out and why, are in
  decision 019. The app copy ships by OTA; the worker copy needs a worker deploy.

## 2026-09-25 — Visit a part from its detail screen (GOO-609, part 2)

- Part detail offers "Visit this part" beside Reflect (`VisitButton`). A Visit asks one prompt
  keyed to the part's role, then offers an optional word for how the user is meeting the part and
  an optional note, and saves. Once saved it offers Reflect, which only opens the record sheet.
  The screen is `app/visit/[partId].tsx`, and every word the flow shows is in
  `src/components/visit/visitCopy.ts`, for the copy review.
- The microphone is never used. A Visit is written only, its entry stays enabled during a take,
  and `visitMicrophoneContract.test.ts` fails if a Visit file starts asking for the microphone.
- Part detail lists the part's recent Visits (`RecentVisits`), newest first, between the stats and
  the quotes: rows only, with no count, score or summary, and nothing at all until there is one. A
  Visit saved on the Visit screen is merged in without a reload, also when the save lands after
  the user left the screen. There is no delete, so a Visit missing from part detail could be saved
  twice.
- An exile shows no Visit until its go-deeper consent is granted (the owner's call): its one prompt
  is exile-forward, and it is not given another role's prompt. The go-deeper row on the same
  screen tells the Visit about a change it writes (`src/data/depthConsentChanged.ts`, sent by
  `setPartDepthConsent` once the server takes the write). Allowing going deeper offers the Visit
  at once. Stopping it hides the Visit, and takes the exile prompt off an open Visit screen unless
  a save has already gone out.
- A failed save locks what was sent, and a retry resends the same payload under the same key; only
  a clock refusal re-times it. A new account gets a new key: a uid switch starts the Visit again,
  because a claimed account keeps the Visits it took over and the old key could answer a new note
  with an earlier Visit's id. Why a save failed is spoken (an announcement on iOS, the line's live
  region on Android), and the Visit's labels follow the in-app text size.
- Visits hide on the Firebase path, which has no Visit RPCs: the entry and the list render and
  read nothing, and the screen says Visits are not available yet.

## 2026-09-25 — Tidy the home redo's leftovers; one voice for record errors (GOO-732)

- Home's empty prompt shows the mic only when tapping it starts a take. With no microphone
  access, a first take still pending, or a take in flight, it shows the journal's book, since
  tapping it there does nothing.
- Android screen readers hear a failed start once, not twice. The status under Record lost its
  live region, which read the error a second time after the tap's own announcement. The screen
  whose tap dispatched the start now speaks its outcome, and nothing else does.
- A failed save after a stop is now spoken on both platforms, once, whichever tab or surface
  stopped the take (RecordingProvider, useFailedSaveAnnouncement). If it failed while the app
  was away, it waits and is spoken when the app comes back, if the error still shows. With the
  reflect modal open on Android, the modal's own error row reads it instead.
- A start whose screen goes before it settles is still answered. Back from a prompt's screen
  while the mic is opening (up to a minute) took the tap away, so a start that then failed was
  spoken by nobody. The screen now hands its tap to RecordingProvider, with the words it already
  spoke for it, and the provider answers it by the same rules. The provider also answers a start
  still opening the mic when App Lock remounts it, and counts that start as a take in flight: the
  reflect modal no longer opens over it (on Android its error row would have read the start's
  failure a second time), and the record controls stay disabled until it settles.
- A status an older take leaves while a start is opening (a failed save's error, an auto-stop's
  hint) is spoken, and the start's own failure after it is still heard. Before, that first status
  ended the tap's listening. No words are spoken twice for one tap, and a new tap refused the
  same way is spoken again. A screen that stays answers its own tap, and a start that records or
  is cancelled adds nothing of its own.
- Tests and internals only: the large home and prompt-screen suites are split to stay under 800
  lines, one test checks that home and the prompt screen read one options instance, the
  mic-denied error is one shared constant (`MIC_DENIED_ERROR`), `journalEmptyPrompt` takes an
  options object, and the local-day fixture moved to `test-support/`.
- Follow-ups filed: GOO-753 (a failed save is lost when iOS App Lock locks the app as the take
  stops) and GOO-754 (a voice for footer errors no tap raised, and save copy on a failed stop).

## 2026-09-25 — The Visit data contract (GOO-609, part 1)

- `createPartVisit` and `listPartVisits` (`src/supabase/journalVisits.ts`, exported through the
  `journal` barrel) wrap `create_visit` and `list_visits` (GOO-607). A part Visit's stance goes in
  `p_stance`, and `p_label` is never sent, because the server refuses a part Visit with a label.
  The write is pinned to the expected account, like the other part writes. The read always names
  the part, since a null part also returns self-finding practices, and drops any row that is not
  a whole part Visit. An unknown stance is kept raw, for `partStanceLabel` to drop.
- `src/data/partStances.ts` is the app's write side of the stance vocabulary, with a picker order
  that is alphabetical so it never reads as a ladder. `backend/scripts/visit-stances.test.mjs`
  fails if it drifts from `create_visit`'s check or the `part_visits` CHECK, and
  `backend-scripts.yml` now filters on the file for both triggers. It and
  `visit-prompt-ids.test.mjs` read the definition in effect through
  `backend/scripts/sql-definitions.mjs`. That reader accepts the upper-case, `$function$`-quoted
  form migrations here also use, and fails if the newest definition cannot be read, instead of
  comparing an older one.
- `src/components/visit/visitPrompt.ts` chooses the prompt. The depth gate for the exile-forward
  prompt is held in the app only: `create_visit` accepts any part prompt id for any part, whatever
  its go-deeper consent. The exile prompt is offered only for a settled 'granted' with the
  reviewed copy. On any other answer, a failed read included, an exile has no Visit
  (`unavailable`): its one prompt is the exile-forward one, and it is not given another role's
  prompt (the owner's call). A part that needs no consent read never waits on one: `useKeyedLoad`
  with `enabled` false reports loading forever.
- Prompt choice upper-cases the role. The store lower-cases `roleCategory`, and
  `unblendingPromptsFor` matches the upper-case enum exactly, so every part would have been given
  the UNKNOWN prompt.
- `visitDraft.ts` builds the payload, and a sent payload is frozen. `create_visit` answers a key
  it has seen with the stored id before it checks anything else, so an edited retry could show a
  note the server never stored. Only a clock refusal re-times it, keeping the key; that refusal
  proves nothing was stored. The start is never after the end when the clock steps back.
- `visitErrors.ts` names a failed save: withdrawn, account changed, part gone, clock, rejected or
  retry. A rejected payload would fail the same way every time, so it is never retried, and it is
  the one refusal besides a fault that the flow reports to Sentry.
- Nothing is user-visible yet: no screen, route or copy. The Visit flow on part detail is part 2.

## 2026-09-25 — Close the two recording windows GOO-742 left open (GOO-747)

- A take that goes live after the app has left is now treated as having left. The AppState
  listener is installed at the commit, after start() resolves, so leaving at any point of the
  start (while it prepared the audio session, or while the mic opened) used to raise no event.
  On Android the take then recorded to the 30-minute cap. The commit now compares the current
  app state with the state at the tap, the way the listener would have:
  - On Android the grace starts at the commit, and the take is cut there.
  - An iOS take is stopped before it is ever shown live.
  - An Eyes-closed take whose screen went off is kept.
  - A mic the OS silenced during the start counts as leaving the app.
  - An app still 'inactive' once the start has prepared is compared from there. That is iOS
    coming back from the permission prompt, and its return is not a departure.
- Android's 300 ms drain after a stop now ends as soon as the app leaves. Before, a stop
  followed by leaving within the drain held the save, with the take only in memory, until the
  app came back. The next take waits out the rest of the drain, measured from the stop, so the
  native mic is released before init.
- A drain that begins after the app has already left ends at once. That only happens when a
  start is cancelled, because a cancel stops a capture no take listener watched (PR #599 review).
- The drain still does not end on the next chunk. Native stop() only sets a flag, so a buffer
  read before the stop can arrive after it. Ending there could drop the true last buffer, the
  tail GOO-483 keeps.

## 2026-09-25 — Per-part "go deeper" control, shown after the GOO-711 owner review (GOO-745)

- `DepthConsentRow` on the part screen shows a part's go-deeper consent, grants it, and revokes
  it at any time through `set_part_depth_consent`. A failed save says so and keeps the previous
  state; a failed read offers nothing to tap. The state logic is in `src/data/depthConsent.ts`.
- Shown after the GOO-711 review under the owner path (2026-09-25): the owner accepted the residual
  clinical-tone risk in writing, and the App Store / wellness-claims review passed. It was not a
  licensed clinical review, and must never be called one. The revoke action reads "Stop going
  deeper". `DEPTH_CONSENT_COPY_REVIEWED = false` hides the control again.
- The app now states its stance: "GoodParts is for journaling and self-reflection. It is not
  therapy, not a therapist, and not a crisis service." (`src/data/appStance.ts`, the website's
  wording). It is the Settings Support footer, and it sits under the go-deeper control. Before
  this, nothing in the app said so outside the crisis card.

## 2026-09-25 — An empty anonymous session is claimed on sign-in; an unread trial count stays unknown (GOO-547)

- Signing in to an existing account from an anonymous session with nothing on it now mints and
  redeems a merge claim too, so `claim_anonymous_data` deletes the empty anonymous account, its
  profile and its seeded prompts. Before, that path skipped the claim and left the account behind
  for good. With nothing at stake, no failure of the claim refuses the sign-in or shows a
  deferred-merge notice. A failed mint, save or redemption signs in anyway and drops the claim,
  and a failed switch rethrows as before. With no session at all, nothing is minted.
- `trialEntriesUsed` is `null` until a profile read answers for the account, instead of an
  initial `0` that a failed read left standing as "no free takes used". A failed profile read is
  now reported to Sentry. The record gate fails open on an unread count, like its other provider
  failures: the server's `trial_exhausted` opens the paywall and keeps the recording. Failing
  closed would show the paywall to new users with every free take unused.

## 2026-09-25 — The unblending prompt library for part Visits (GOO-608)

- `src/data/unblendingPrompts.ts` serves the static, role-keyed prompts a part Visit offers
  (GOO-601), from `unblending-prompts.json`. That file is generated from the backend manifest, so
  the Visit RPCs (GOO-607) and the app validate against one list.
- The five prompts are the reviewed HER-136 wiki copy, unchanged, keyed to PROTECTOR, EXILE,
  FIREFIGHTER, MANAGER and UNKNOWN. A missing or unrecognised role falls back to UNKNOWN. There
  is no Self prompt (decision 017).
- The exile prompt is marked `exileForward`, so the Visit flow (GOO-609) asks the protecting
  part's permission first, per the depth gate (GOO-694). No UI yet.

## 2026-09-25 — Separate transcription discard effects from queue state

- Moved the retry/discard policy and its ordered destructive executor out of the pure
  transcription-queue reducer. The queue now contains only deterministic state transitions;
  the discard boundary retains the existing worker-release, WAV-delete, then durable-record-delete
  sequence and its coverage.

## 2026-09-24 — End an Android take when the user leaves, cut where they left (GOO-742)

- Per the RN 0.86 source (not yet confirmed on a device), Android pauses JS timers while the app
  is away, so the 1.5 s auto-stop grace (GOO-482) never fired. A take kept recording through
  the whole absence, and the return cancelled the stop. Its duration and the 30-minute cap
  froze too.
- The grace is now 10 s (owner's call). It is measured on the PCM stream's clock, since data
  events still reach JS while timers are paused. A dialog left up that long ends the take like
  leaving does. The take ends at whichever comes first: the next chunk after the window, the
  'silenced' event Android 10+ may send for an app the user left, or the return to the app. It
  is saved cut at the moment the app was left, without waiting on the drain timer.
- Duration and the cap follow the wall clock since the take went live, so the cap also holds
  for an Eyes-closed take whose screen is off.
- Whichever of the cap and the departure grace runs out first ends the take. A take that
  starts right after one cut at a departure waits out the drain it skipped, so the native mic
  has been released before the next init.

## 2026-09-24 — Listen to a prompt's question, then answer it (GOO-739)

- A new Settings row, "Read prompts aloud" (off by default), adds Listen above Record on a
  prompt's own screen. Tapping it reads the question in the phone's own voice. When the reading
  ends, the take starts exactly as Record starts it, attributed to the prompt's part or person.
  Record stays available and skips the reading.
- Nothing plays without a tap, and leaving the app stops the reading without resuming it
  (decisions 023 and 028). The first draft's read-on-open and screen-off playback were cut.
- On Android, the speech controller now waits for the TTS engine to start before the first
  utterance. A reading stopped while the engine was starting could otherwise play later, into a
  take. This also covers insight playback.
  - A stop ends the wait at once.
  - Listen starts the engine when it appears.
  - An engine that hasn't started after 10 s gets an error on that tap and a retry on the next.

## 2026-09-24 — Account rows wait for the account, and delete only what was confirmed (GOO-525)

- The Sign in / Sign out row and the delete row stay inert until `getAccount()` answers.
  Before, the screen's SIGNED_OUT placeholder let a signed-in user open the "you are not signed
  in" delete dialog, or be offered "Sign in", during the first fetch.
- When the identity could not be verified and the local session is not linked, the auth row
  reads "Check sign-in" and does nothing. It no longer offers a sign-in that fails and then
  shows the anonymous-data warning over copy that is false for that session (defect 24).
- `deleteAccount(confirmed)` refuses with `AccountDeleteBlockedError` when the account it
  re-reads is not the one the dialog was opened for: a different signed-in state, or a different
  uid, meaning the session moved to another account while the dialog was open. The uid is pinned
  down to `auth.deleteAccount`, together with whether the confirmed session was anonymous. It
  refuses a session holding any other account, or the same uid after `linkIdentity` upgraded it in
  place, before it purges or deletes anything. `Account` now carries the uid it was read from, and
  `anonymous: true` for an anonymous session. With no session at all, the delete row says there is
  nothing to delete instead of offering a dialog that can only refuse.
- The row rules live in `src/components/settings/accountRows.ts`, under the coverage gate.

## 2026-09-24 — Keep a pending merge claim for the server's full 24 hours (GOO-750)

- The server's merge-claim lifetime went from one hour to 24 hours (GOO-545, migration
  `20260924000001`). The client's `CLAIM_CLIENT_TTL_MS` now matches it: 24 hours plus a 5-minute
  margin, instead of one hour. A pending claim saved on the device is kept, and redeemed, for as
  long as the server would still accept it.
- The follow-up retry cap (about 64 minutes) and `MERGE_CLAIM_CONSUMED_PROOF_MS` (45 minutes) are
  unchanged on purpose. A `claim_not_found` within 45 minutes of minting is still well inside the
  server's lifetime, so it still proves the claim was consumed.
- The 2026-09-14 entry below describes the server lifetime as one hour. That was true then.

## 2026-09-24 — Stop a take from the App Lock screen (GOO-738)

- A take still running when App Lock locks (an Android return inside the auto-stop grace, or an
  Eyes-closed take through a screen-off) now shows on the lock screen. The lock screen shows the
  take's status, its elapsed time, and Stop and save, or Cancel while the mic is still opening.
  It never shows the prompt or any journal content.
- A lock-screen stop saves through the normal queue. Unlock waits until the save settles, because
  a failed save is shown only there. A successful unlock hands a live take back to the recording
  sheet.

## 2026-09-23 — Reflect on selected trailhead phrases (GOO-662)

- Read-only selection on entry transcripts and uncited insight prose opens the shared reflect recorder with the selected phrase.
- Reflections remain linked to their parent entry or insight; cited entry links and source text are unchanged.

## 2026-09-22 — Pluralize Parts and Mentions counts (GOO-534)

- Singular collections now show “1 part” and “1 mention”; all other counts retain plural labels.

## 2026-09-22 — Scope merge-candidate prompt retirement to its starting session

- Prompt resolution now carries the expected account to the RPC and only removes the local prompt if that session is still current.

## 2026-09-22 — Define Self-Finding provenance rows (GOO-705)

- Added a pure mapper for completed `self_finding` practices with prompt provenance, timestamps,
  optional labels, and `part_id: null`; it cannot create a `SELF` part or role.
- Abandoned drafts and malformed or part-shaped reads fail closed; no write is produced for an
  incomplete practice.

## 2026-09-22 — Consolidate cloud-consent record validation

- Reused one covered current-disclosure parser for account-bound and unbound consent records;
  storage compatibility and per-account consent behavior are unchanged.

## 2026-09-22 — Seed Self-Finding Visit prompts (GOO-704)

- Added seven typed, non-clinical prompts covering body settling, curiosity, noticing, and
  readiness before a Visit.
- The pure selection helper rotates deterministically and never introduces a part named Self.

## 2026-09-22 — Isolate pending merge-claim redemption policy

- Moved destination and permanence decisions out of the anonymous-data sign-in guard into a
  dedicated, fully covered module; sign-in behavior and claim safety rules are unchanged.

## 2026-09-22 — Add account-wide privacy withdrawal controls (GOO-687)

- Added signed-account controls in Settings to withdraw or restore future collection and optional sharing.
- Reads and writes use the existing server RPCs; local cloud consent is treated as a cache and failed withdrawal checks fail closed.
- Withdrawal preserves existing journal entries and subscriptions; no native or dependency changes.

## 2026-09-22 — Ship opt-in Eyes-closed recording (GOO-698)

- Added an opt-in recording mode with Android screen-lock/display-off survival and brief AppState
  pause handling; audio-focus loss still stops a take, and iOS retains its foreground-only
  lifecycle.
- Start/stop remains usable without watching the waveform through the large recording
  surface and haptic feedback; the mode submits one whole file through the existing queue.
- Kept the feature private and deliberately excluded streaming, silence auto-submit, streaks,
  and focus-minute metrics.

## 2026-09-21 — Clarify iPhone-only App Store coverage (GOO-696)

- GoodParts already sets `ios.supportsTablet` to `false`; the screenshot gate
  now requires only the declared iPhone buckets and explicitly excludes iPad.
- The ASC evidence record treats the current iPhone-only inventory as
  structurally complete; visual provenance and the rejected-set comparison
  remain release-issue evidence.

## 2026-09-21 — Bundle mobile license notices (GOO-578)

- Added Settings → Open-source licenses to GoodParts, BecomingOne and Shanks, using an offline
  native list with npm, CocoaPods/Gradle and font attribution. Preserved Apache NOTICE and
  bundled archive license text; native builds fail on missing license bodies.
- CI checks emitted iOS/Android source maps against the attribution inventory. Font hashes
  pin the captured copyright/RFN. Local meditation modules were already UNLICENSED.
- Included emitted notices in runtime fingerprints and moved BecomingOne from appVersion to
  fingerprint, preventing OTAs from leaving stale native attribution. All apps need new binaries.
- Typechecks/tests and release exports pass; GoodParts retains 100% coverage (3,917 tests).
  Native build/resource checks, EAS archive verification and measured fingerprints are in the
  [maintenance guide](../../docs/mobile-license-notices.md). No submission or release performed.

## 2026-09-21 — Add screenshot-provenance release gate (GOO-696)

- Added a named-owner pre-submission gate for genuine iPhone and iPad captures,
  provenance, stale-copy review, approved-asset storage and ASC read-back.
- Required the release issue to record both a passing GOO-688 replacement-set
  run and a failing rejected-build-96 run; the current ASC set is documented as
  failing because it has no iPad bucket and was the rejected set.

## 2026-09-21 — Refuse new collection for a withdrawn account (GOO-684)

- The four admit RPCs (`submit_entry`, `submit_audio_entry`, `reanalyze_entry`, `seed_prompts`)
  refuse once the account has withdrawn consent to collection, checked immediately after the
  account lock so the gate cannot race an in-flight submit.
- Enforced in the database because that is the only layer old builds reach: a store build on an
  older runtime version never receives an OTA, so a client-side check alone could never cover
  them. The app translates the new `processing_withdrawn` code into words rather than showing
  the bare server token.
- Withdrawing optional sharing alone blocks nothing, and reads stay allowed throughout — a
  withdrawal must not read as a deletion.
- No dependency or native configuration changes; OTA-safe.

## 2026-09-21 — Correct App Store privacy metadata (GOO-672)

- Applied owner-approved description, cloud-transcription review instructions and canonical
  privacy links to version 1.0/build 96; verified by reading App Store Connect back.
- Published linked Name, Health and Audio Data declarations and journal personalization use.
- Preserved review credentials. Version remains REJECTED; subscription submission and launch
  remain separate work. See [verification](../../docs/app-store/GOO-672-verification.md).

## 2026-09-20 — Distinguish pending microphone checks from denial (GOO-531)

- Hide the permission prompt until the first native read settles, while keeping capture
  disabled and the journal readable.
- Show the existing retryable error message on failed permission reads, including refresh
  failures after a grant request. Successful refresh clears the failure state.
- Regression tests drive the real hook and native-edge failures; no native or dependency changes.

## 2026-09-20 — Bound startup loading (GOO-529)

- Give authentication, pending-merge redemption and the first journal load one 15-second
  budget. A hung request now reaches the existing error/Retry state.
- Ignore results from timed-out or superseded bootstrap attempts, including journal load
  success/failure and prompt seeding; retain existing account-change guards and merge retries.
- Applies to Supabase and the Firebase fallback. No native or dependency changes.

## 2026-09-20 — Recover merged reflections (GOO-593)

- A queued reflection rejected because its part/person was folded by an account merge can
  retry without that unavailable subject. Persist the fallback before showing the Retry notice.
- Retain audio, owner, merge/consent provenance and the original submission identity. Storage
  failures and concurrent account changes/discards remain safe; unrelated errors keep the link.
- No backend, dependency or native configuration changes.

## 2026-09-20 — Keep capture and sign-in from racing (GOO-592)

- Apple and Google sign-in now refuse before opening the native sheet while a take is
  starting, live or saving. Existing busy-warning UI tells the user to finish the take first.
- An admitted sign-in prevents new captures until its own completion, cancellation or failure.
  Separate holds survive overlapping/superseded sign-ins; a finalize counter survives UI resets
  and newer takes, so an older save cannot disappear from the admission decision.
- Existing durable take counts, merge claims and proven-merge adoption remain in charge after
  capture settles. No native/dependency changes; OTA-safe.

## 2026-09-20 — Resume interrupted model downloads (GOO-536)

- Download the pinned voice model in validated 8 MiB HTTP ranges. Append each completed
  range through FileHandle and resume from the actual retained prefix on either platform.
- Preserve orphan Android prefixes and partial writes; reject mismatched Content-Range,
  wrong-length bodies and error pages. A complete 200 fallback replaces rather than appends,
  removing any retained prefix first so the move cannot fail on an existing destination.
- Remove opaque native resume-token handling, which could not recover a failed iOS task.
  Keep Wi-Fi checks, storage admission, bounded retries and exact final-size validation.
- Native-edge tests cover relaunch, interrupted append, failed transfers, malformed responses,
  cleanup and Wi-Fi changes. No dependency/native configuration changes; OTA-safe.

## 2026-09-20 — Align SDK 57 patches (GOO-564)

- Align the packages Expo reports, **except** React Native and its Jest preset. Expo is 57.0.24;
  React Native and `@react-native/jest-preset` stay on the SDK 57 baseline 0.86.2, and `jest-expo`
  is pinned to exactly `57.0.4`. TypeScript stays ~6.0.3.
- The Jest preset is why the pin is exact rather than `~57.0.4`. `jest-expo` 57.0.5 peers
  `@react-native/jest-preset: ^0.86.3`, which only pairs with React Native 0.86.3 — off the SDK 57
  baseline, so the `deps` gate rejects it and npm cannot resolve the tree with 0.86.2 alone. A
  caret-or-tilde range re-admits 57.0.5 the moment it exists, so the range is what drifted the
  trio off-baseline in the first place. Off-pin upgrades wait for the next SDK.
- **Correction (GOO-790):** 0.86.3 is not off the SDK 57 baseline. The gate compared this PR
  against its base, expo 57.0.13, whose `bundledNativeModules.json` pins React Native 0.86.2 and
  `jest-expo` ~57.0.4. But expo 57.0.24, which this entry installs, pins React Native 0.86.3 and
  `jest-expo` ~57.0.5. The pins above therefore held the trio one patch *behind* the SDK they ship
  with. GOO-790 moves them to 0.86.3 and exactly 57.0.5.
- Review audio, notifications, file-system, secure-store and updates changelogs; no app API
  changes needed. Re-fetch version-pinned upstream licence texts and regenerate notices. Both
  metro 0.84.4 and 0.84.5 ship — `@expo/metro` pins 0.84.5 exactly — so the 0.84.5 texts are swept
  at their own tag, as are the nested 0.86.2/0.86.3 @react-native/* copies and ob1; notices
  cover 910 of 920 packages. The 10 without text ship no root LICENSE and are the same 10
  already missing on main.
- iOS fingerprint: `8eb2e003d8e96e44445df14b75ea067aa97ba8a1` (191 sources). Android:
  `5b7c2ed3412059635bb0921b1a6ac5c03cdf44ed` (192). New native/store builds required — native
  package versions move, so this cannot ship as an OTA update. Measured on this branch with the
  installed `@expo/fingerprint` 0.20.13, per platform. These are recorded as the resulting state
  rather than as a before/after pair: `main` carries an older pinned fingerprint binary, and a
  hash produced by one version is not comparable with one produced by another.
- Expo check, 21 doctor checks, typecheck, 3,800 tests at 100% coverage, and both Metro exports
  pass. Audit retains 14 findings (8 high, 6 moderate), attributed in the PR.
- Development build blocked before upload: EAS lacks internal-distribution credentials for
  ExpoWidgetsTarget. Recording/transcription/save and notification device smoke remain pending.

## 2026-09-20 — Opt-in spoken insights (GOO-561)

- Brief and detail Play/Stop controls use Expo Speech 57.0.3 with a shared, cancellable queue.
  Script selection reuses detail paragraphs, removes citation ordinals/formatting, and chunks
  long text to the native limit. Background, navigation, account changes, and recording stop it.
- iOS speech uses its own system-managed session. Recording awaits native speech stop before
  its existing audio-mode setup; failed stops keep the microphone closed and remain retryable.
- New native build required. Measured iOS fingerprint: `026428adf316bd30ca3b4816f4a0347640213f42`
  (188 sources) → `cf48eb6df3162a23f33e810d22d2eaa2775935dc` (189). Android:
  `7ac9243084d390ff9292d854452fc418d0c92128` (189) → `2939087cea2a76f69933e3b83a6af4134197dbb3` (190).
- Device voice availability, iOS silent mode, and audible recording handoff need a physical-device
  smoke test on the new build. No store build or production deployment was performed here.

## 2026-09-20 — Generate backend contracts and align progress (GOO-553)

- Admission metadata, including prose and provenance, is generated from the backend authority.
- The worker's ordered stage keys generate the app copy; required CI rejects stale output.
- Supabase progress ends at mapping, before post-enrichment; Firebase retains its legacy tail.
  Fractions derive from the selected sequence instead of another hand-maintained table.
- No dependency, package script, lockfile, or native configuration changes.

## 2026-09-20 — Reject thin transcripts before submission (GOO-527, GOO-528)

- The shared transcription drain admits five or more whitespace-separated words. Empty
  and short results purge the local job/audio before any entry submission.
- Both the top-bar peek and activity queue show the requested “Nothing to work with yet”
  copy with a single OK action that resolves the panel, without retry or discard confirmation.
- Audio-first uploads remain unchanged: their transcript is produced after server admission.
- Covered the word-count boundary, drain rejection/cleanup, and dismiss-only controls;
  existing successful-transcription fixtures now contain admissible text.

## 2026-09-20 — Shared Supabase client version (GOO-568)

- Worker and three edge functions now pin 2.116.0; the app already resolved 2.116.0
  and now declares it exactly. The version guard checks the app manifest and lockfile,
  with app package changes included in backend-script CI triggers.
- App fingerprints are unchanged: iOS `026428adf316bd30ca3b4816f4a0347640213f42`
  (188 sources), Android `7ac9243084d390ff9292d854452fc418d0c92128` (189 sources).
- App, worker, edge and SQL integration suites pass. The real upgraded client's
  expected-caller header reaches the fetch boundary. Run the production header verifier
  after deployment; this change has not deployed the backend.

How the GoodParts context mesh changes over time. The first entry is the baseline: it records
the state of the project on the day the mesh was written, reconstructed from the code that
already existed. Every change after that is appended **below** it, newest last.

---

## [Current State] - Context Mesh Added

**Date**: 2026-07-29

The Context Mesh was added to a codebase that was already in production. Nothing in this
entry describes new work — it is a record of what existed when the documentation started, so
that later entries have something to be a diff against.

### Features documented

Ten features, all implemented and shipping. See [project intent](../intent/project-intent.md)
for how they relate.

1. [Voice Journaling](../intent/feature-voice-journaling.md) — speak an entry, get it
   transcribed and submitted.
2. [IFS Parts](../intent/feature-ifs-parts.md) — the catalog of recurring inner parts, with
   roles and history.
3. [People and Mentions](../intent/feature-people-and-mentions.md) — people, pets, places, and
   situations, with relationship and warmth.
4. [Insights](../intent/feature-insights.md) — cross-entry observations, each openable as a
   recording prompt.
5. [Guided Prompts](../intent/feature-guided-prompts.md) — prompts woven from the user's own
   parts and mentions, plus server-suggested ones.
6. [Pipeline Visibility](../intent/feature-pipeline-visibility.md) — live progress and honest
   failure states for every entry in analysis.
7. [Subscription and Trial](../intent/feature-subscription-and-trial.md) — paid access with
   monthly, annual, and lifetime options.
8. [Onboarding](../intent/feature-onboarding.md) — first-run explanation, focus question, and
   readying the app so the first recording works.
9. [Privacy Controls](../intent/feature-privacy-controls.md) — app lock, a plain-language
   account of the data, full export.
10. [Reminders](../intent/feature-reminders.md) — optional local reminders at a chosen time on
    chosen weekdays.

### Tech stack documented

Thirteen decisions, all reconstructed from the implementation. Where the original reasoning
was not recorded anywhere in the repository, the decision file says so rather than inventing
one.

- [001 — Tech stack](../decisions/001-tech-stack.md)
- [002 — On-device transcription](../decisions/002-on-device-transcription.md)
- [003 — Cloud transcription](../decisions/003-cloud-transcription.md)
- [004 — Supabase over Firebase](../decisions/004-backend-supabase-over-firebase.md)
- [005 — State management](../decisions/005-state-management-zustand.md)
- [006 — File-based navigation](../decisions/006-navigation-expo-router.md)
- [007 — In-app purchase](../decisions/007-iap-revenuecat.md)
- [008 — OTA runtime version](../decisions/008-ota-runtime-version.md) — written after a
  production incident in which an over-the-air update reached builds that lacked the native
  modules it required.
- [009 — Submit idempotency](../decisions/009-submit-idempotency.md) — the submit RPC takes a
  client-supplied key, backed by a partial unique index; the migration was applied to
  production on 2026-07-29.
- [010 — Error monitoring](../decisions/010-error-monitoring-sentry.md)
- [011 — Testing strategy](../decisions/011-testing-strategy.md) — full coverage on plain
  TypeScript modules, no component render tests.
- [012 — Design system](../decisions/012-design-system.md)
- [013 — Recording surface](../decisions/013-recording-surface.md)

### Patterns identified

Eight recurring patterns, each with an example taken from a real file in this repository:

- [Covered pure helper](../knowledge/patterns/covered-pure-helper.md) — push every branch
  decision into a plain TypeScript module so it can be tested, and keep the component a thin
  glue layer.
- [Durable transcription queue](../knowledge/patterns/durable-transcription-queue.md)
- [Resolve after insert](../knowledge/patterns/resolve-after-insert.md)
- [Fail-safe destructive gating](../knowledge/patterns/fail-safe-destructive-gating.md) —
  delete a user's audio only on proof the work was never admitted; treat unrecognised errors
  as "do not delete".
- [Bounded post-commit await](../knowledge/patterns/bounded-post-commit-await.md)
- [Config contract test](../knowledge/patterns/config-contract-test.md)
- [Theme via useTheme](../knowledge/patterns/theme-via-usetheme.md)
- [Idempotent RPC](../knowledge/patterns/idempotent-rpc.md)

Two anti-patterns, each written up from the incident that motivated it:

- [Constant with two meanings](../knowledge/anti-patterns/constant-with-two-meanings.md)
- [Inferring success from timeout](../knowledge/anti-patterns/inferring-success-from-timeout.md)

---

<!-- Append new entries below this line, newest last. -->

## fix: clear stale pending transcription cards on session rotation (2026-07-30)

After #189 scoped the durable queue by `uid`, sign-out still called `initialize()` without
`reset()`, leaving the prior session's optimistic pending cards in the Zustand store. Those
cards are not uid-tagged, so they remained visible on a fresh anonymous session; Retry could
strand a card in `transcribing` while the worker correctly parked the foreign job. Settings
sign-out now mirrors account deletion (`reset()` then `initialize()`), and `RecordingProvider`
clears pending cards whenever `uid` changes before `resumeTranscriptionForSession()` replays.

## feat: add trustworthy expanded insight detail (2026-08-09)

Insight cards now open a dedicated Expo Router detail screen with a longer explanation,
linked source entries and parts, and the existing reflection and copy/share actions. The
route marks the insight read on open, fetches cold-cache IDs directly, falls back to the
short body for older rows, and recovers clearly when a regenerated insight no longer exists.
Reads also tolerate the mobile app arriving before the `detail_body` migration, and a later
store refresh supersedes an earlier cold-cache miss.

## feat: hand off completed foreground analysis once (2026-08-10)

An authoritative transition to `enriched` now produces one privacy-safe root handoff when
the active user is away from the Journal and matching entry. Nearby completions coalesce,
recording and lock surfaces defer it, and accessibility settings govern its motion and
timeout. Matching completion pushes are suppressed only in the foreground, while push taps
route to the completed entry and background delivery remains unchanged.

## chore: align the mobile toolchain with Expo SDK 57 (2026-08-10)

Expo's supported resolver aligned 19 mismatched packages to the SDK 57 patch baseline,
including Expo 57.0.11, React Native 0.86.2, TypeScript 6.0.3, Reanimated 4.5.1, and
Worklets 0.10.1. Clean install, Expo dependency validation, and all Expo Doctor checks are
green, as are clean local iOS simulator and Android APK Debug/Release builds. Compatible
development-tool audit fixes were applied; the remaining audit cascade comes only from
Metro's asset parser and Expo's Xcode project writer, has no SDK-57-safe fix, and is
recorded with exact paths in [001 — Tech stack](../decisions/001-tech-stack.md).
Because native inputs changed under the fingerprint runtime policy, this release requires a
new binary before dependent production updates.

Production build delivery completed with iOS build 91 and Android versionCode 11. The iOS
build is approved and active in TestFlight for the internal Team Nick and external Friends
groups with tester notes and auto-notify enabled. A first EAS attempt exposed local native
artifacts under `node_modules` as a fingerprint input; a clean `npm ci` made the local and
remote fingerprints deterministic before the successful builds.

## fix: keep the activity button's meaning stable (2026-08-16)

The top-bar activity button now always opens the activity screen, including while pipeline
work is in flight. The peek strip's chevron remains the sole control for expanding and
collapsing the compact drawer, and the activity button keeps one stable accessibility label
with its current processing and failure counts.

## fix: read the session from a locked keychain (GOODPARTS-IOS-17) (2026-08-16)

Every production event was a background `secureStorage.get` (`in_foreground: false`)
throwing `KeyChainException: User interaction is not allowed`. SecureStore defaults to
`WHEN_UNLOCKED`, so Supabase's background token refresh could not read the session; the
adapter treated that as "keychain gone" and either fell back to AsyncStorage or reported
no session. Writes now use `AFTER_FIRST_UNLOCK` (not `THIS_DEVICE_ONLY` — an anonymous
session is the account and must survive a backup restore), existing items are rewritten
on the next successful read, and a locked-device miss returns the in-memory session
instead of paging Sentry or minting a second anonymous user.

**Correction (2026-09-16, GOO-588).** "Existing items are rewritten on the next successful
read" never worked on iOS, and the rewrite was a no-op from the day it shipped.
`expo-secure-store@57.0.1`'s `set()` puts `kSecAttrAccessible` only into the `SecItemAdd`
query; an existing item returns `errSecDuplicateItem` and falls through to a `SecItemUpdate`
carrying `[kSecValueData:]` alone, so the accessibility class is never changed. Everything
else in this entry holds. Affected installs — those that wrote chunked keys between
`d2a4324` and `8c71ce2` and never signed out — keep WHEN_UNLOCKED until a sign-out, which
deletes the keys and lets the next write land as a genuine add.

## fix: include local transcription takes in Activity (2026-08-16)

The Activity screen now merges pending on-device and cloud transcription takes
with server pipeline jobs in a newest-first timeline. Processing and failed
filters cover both sources, the empty state reflects both, and failed local takes
retain the same Retry and Discard recovery controls as the top-bar peek.

## fix: configure Android completion pushes (GOO-473) (2026-08-16)

Android production builds now initialize the GoodParts Firebase application through
the generated `google-services.json`, and EAS uses a dedicated least-privilege FCM V1
service account to send completion pushes. A config contract test keeps the Firebase
client package aligned with the Expo Android application id.

## fix: resume completed-but-truncated voice model downloads (GOO-474) (2026-08-16)

When Expo reported a successful 2xx download with an undersized model file, every retry
deleted the usable prefix and restarted the full 148 MB transfer. The downloader now
preserves a non-empty partial file as resumable state, while empty and oversized files
still restart cleanly.

## chore: refresh Expo SDK 57 patch dependencies (GOO-464) (2026-08-17)

Seventeen Expo packages now match the current SDK 57 patch baseline. TypeScript remains
temporarily excluded from Expo validation for its separate governance ticket. Clean install,
Expo validation, all Doctor checks, typecheck, full coverage, and iOS export pass. The iOS
fingerprint changed to `b36d266939d284b3d59764138ea6a7e3eb2d285f`, so this dependency
set is held for the next native store build rather than shipped OTA.

## chore: pin the app toolchain to Expo and CI majors (GOO-470) (2026-08-17)

TypeScript is back on Expo SDK 57's 6.0.3 baseline, `@types/node` is back on the Node 22
line used by CI, and the temporary Expo validator exclusion is gone. Dependabot may still
offer minor and patch updates for both tools but cannot silently re-land a new major. The
iOS fingerprint is unchanged, confirming the change is development-only.

## chore: clear actionable npm audit findings (GOO-465) (2026-08-17)

The transitive Nano ID and UUID findings are patched without changing application code,
reducing `npm audit` from 27 findings to 17 highs and no moderates. The residual findings
all trace to Metro's archived `image-size` parser; its two denial-of-service advisories,
build-time reachability, and lack of a released fix are recorded in Decision 001. Package
metadata is a fingerprint input, so existing binaries cannot receive this merge by OTA;
the dependency set must ride the next store build.

## fix: describe concurrent activity honestly (GOO-477) (2026-08-17)

The top-bar peek now names a pipeline stage only when every in-flight entry shares it;
mixed-stage queues use neutral group copy, and the progress track averages the queue rather
than borrowing the leading entry's fill. The compact drawer remains a four-entry preview,
but its footer quantifies any entries omitted before routing to the complete Activity list.

## chore: remove redundant direct development dependencies (GOO-472) (2026-08-17)

The app no longer declares `lodash`, `stacktrace-js`, or `test-renderer` as direct
development dependencies. Clean install leaves them only under the tools that own them:
`jest-expo` supplies the first two and React Native Testing Library resolves the third as
its peer. Typecheck, full coverage, and iOS export remain green, and the clean iOS
fingerprint remains `d4c769f7149a4d8132266cd040aa8f13238d70e3`.

## chore: bump @supabase/supabase-js to 2.112.3 with the backend (GOO-471) (2026-08-18)

The app moves `@supabase/supabase-js` from `^2.112.2` to `^2.112.3` in the same change set
as the worker and the three edge functions in `feeling-mindful-supabase` (#147), so all
three surfaces that share one Postgres schema and Realtime channel run the same client. The
lockfile moves only the six `@supabase/*` sub-packages. 2.112.3 carries tracing-only fixes;
nothing here uses supabase-js tracing. Typecheck, the full Jest suite at 100% coverage, and
the dependency-bump gate pass; the clean iOS fingerprint is unchanged at
`d4c769f7149a4d8132266cd040aa8f13238d70e3` — measured before and after, not assumed — so
this can ship over the air. The backend repo now carries a CI guard
(`scripts/check-supabase-js-pins.mjs`) that fails when its own homes disagree; the app is
the one home that guard cannot see, so keep this pin moving with GOO-471-style bumps.

## fix: skip orphan WAV cleanup when transcription queue is unreadable (2026-08-30)

When `readPersistedJobs()` failed (AsyncStorage throw or corrupt JSON), startup still
deleted every on-disk `recording-*.wav` because the survivor set was empty. Sign-in was
already blocked via `pendingTakeCount() === null`, but the WAVs were gone before that gate
mattered — permanent recording loss on a transient storage read failure. Orphan cleanup now
runs only when `shouldDeleteOrphanWavs(persistedJobsUnreadable)` allows it, matching the
fail-safe destructive gating pattern used elsewhere in the transcription pipeline.

## 2026-09-07 — Startup sweep orchestration pinned in transcriptionQueue

Extracted `planStartupPersistedRewrite`, `planOrphanWavDeletions`, `resolvedPendingTakeCount`,
and `queueAfterPersistAdd` so the GOO-350/353 fail-closed wiring in `recording.ts` is
unit-testable without mocking AsyncStorage or the file system. `recording.ts` now delegates
to these planners; behavior unchanged.

## 2026-09-13 — Play release state is readable from the repo, and three status claims corrected

`scripts/play-status.mjs` prints every Play track's releases,
statuses and versionCodes from the Play Developer API, using the gitignored service account
`eas submit` already authenticates with. Auth is a hand-signed RS256 assertion over
node:crypto — google-auth-library would have been the first dependency added solely for a
read-only tool, and this repo treats the fingerprint as a budget. Each run creates a Play
*edit* and abandons it, so it stays read-only in effect despite the API's transactional shape.

It exists because the answer to "is the Android beta running?" was only in Play Console, and
the distinction that matters — a rolled-out release versus a `draft` nobody started — does not
appear in `eas build:list` or in any repo doc. Reading it for the first time found the closed
testing release parked as a draft: vC14 is `completed` on internal and a `draft` on `alpha`,
which reaches no testers and starts no 14-day clock.

Three claims corrected as a result, all of which had asserted more progress than the store
had:

- `docs/android-play-release-runbook.md` status block now states the measured track state and
  names the script as how to re-measure it; §1 gained the same pointer, because a
  promotion that silently stops at a draft is the failure this runbook most needs to catch.
- §7 previously *mandated* the claim "Android in closed testing" in `project-intent.md`, which
  would have kept the false statement authoritative. It now requires the status to match what
  Play serves, and to avoid "closed testing" until a closed release is actually rolled out.
- `context/intent/project-intent.md` accordingly reads "live on internal testing; a
  closed-testing release created but never rolled out".

No decision record accompanies this: the change is a read-only diagnostic plus corrections to
prose that was already wrong, not a new technical approach. GOO-498 (Android events filing
under the `goodparts-ios` Sentry project) is the one engineering item that blocks reading
closed-test signal; its code half landed the same day, below.

The same day's work also landed the code half of GOO-498. Android crash reports had been
filing as `GOODPARTS-IOS-*` in the `goodparts-ios` project, and the fix could not be an EAS
variable: EAS environments are `development`/`preview`/`production`, never per platform, so one
`EXPO_PUBLIC_SENTRY_DSN` serves both binaries. `resolveSentryDsn(Platform.OS, …)`
(`src/services/sentry.ts`) now prefers `EXPO_PUBLIC_SENTRY_DSN_ANDROID` on Android and falls
back to the shared value, which makes the change non-regressive by construction: without the
new variable every platform reports exactly where it does today, where a platform resolving to
nothing would instead trip decision 010's `enabled: !!dsn` gate and go silent.
`assert-production-env.mjs` notes the fallback rather than requiring the variable, because that
script gates the production OTA publish and a `REQUIRED` entry would fail it before the EAS
variable could exist. Promoting that check is the last step, after the Sentry project and the
variable — see decision 010.

Remaining on GOO-498: `goodparts-android` was created in the `feeling-mindful` Sentry org as part
of this work, so the DSN exists. What is still missing is `EXPO_PUBLIC_SENTRY_DSN_ANDROID` in the
EAS production environment, which is a production-affecting write left to the human. Android
source maps also still target `goodparts-ios` — the config plugin in `app.json` is not
platform-conditional, and making it so collides with the contract test that reads `app.json` off
disk.

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active
- **Note**: Documented from existing implementation

## 2026-09-13 — Account-switch PR review corrections

Removed synchronous submit scope checks; the expected-caller RPC contract and upload owner assertion from GOO-557 enforce account ownership after authentication. Old pagination completions no longer clear a newer session’s loading flag. Added a real store race regression and retained audio on account mismatch because an earlier timed-out admit may already reference the retry path.

## 2026-09-14 — Expired deferred merge claims surface once instead of disappearing silently

Deferred anonymous-to-account merge claims no longer drop `claim_not_found` and `not_anonymous`
in silence. `redeemPendingMergeClaim()` now reports those spent outcomes to Sentry with the
stored anonymous source uid, while still dropping `cannot_claim_self` quietly because that path
means the session never left the minting account. The journal store records a one-shot notice for
the observable spent outcomes, but only publishes them while the same account still owns the
attempt; `claim_not_found` waits for its owed reload result so a previously committed merge does
not raise a false data-loss alert. A root presenter alerts the notice once so a user who was
previously told "we’ll keep trying" is not left with silent, stranded rows after the claim is
gone.

## 2026-09-14 — The spent-claim notice waits for its reload and stops guessing why

Review follow-up to the entry above. The server raises `claim_not_found` both for an expired
claim and for one an earlier attempt already consumed, so the notice no longer says the transfer
expired: it says the move could not be confirmed and points to support in Settings. The
`not_anonymous` copy says the entries belong to another account with its own sign-in and that
nothing was deleted. Neither mentions retries, which may still be reloading when it appears.

The rule for when it shows moved out of `journalStore.ts`, which is outside the coverage gate,
into `decideClaimNotice` (`src/services/mergeClaimOutcome.ts`), driven by
`src/services/mergeClaimRetry.ts`. `not_anonymous` shows at once, from the bootstrap's hand-over
before its load (`handsOverBeforeLoad`), so a load that never settles cannot hold it back.
`claim_not_found` shows once the reload it owes lands for the same account: in the same attempt, a
follow-up, a later trigger, or the bootstrap's hand-over after its load. A landed reload is no
longer read as proof that rows moved. Before, it suppressed the notice, so the common case of an
expired claim on a working
network showed nothing; now it only decides when the notice shows. The follow-up cap and a
follow-up due in the background leave the notice owed together with its reload, and a move to
another account drops both. A step that finds the store on another account drops the notice at
once, even when it happens during the reload and the reload debt itself waits for the next attempt.

One `claim_not_found` the client can prove was consumed stays silent, as it was before. A deferred
sign-in often finishes its merge in the re-bootstrap straight after: the earlier response was lost,
or the request was aborted after the server committed, and the next redeem gets `claim_not_found`
over a journal that already has the entries. `auth.ts` remembers in memory when this process
started minting each token. A `claim_not_found` less than 45 minutes after that (the server's
lifetime is one hour) cannot be an expired claim, so `claimNotFoundProvesConsumed` marks the
outcome `consumed`. It still owes its reload and is still reported to Sentry, tagged
`consumed: proven`, but no notice is shown. A token from an earlier launch has no mint time and
keeps the neutral notice.

One showing per claim: the retry recognises the bootstrap handing the same outcome over before
and after its load. A token that already settled in this process, redeemed or refused as spent, can
come back when the SecureStore delete after it failed; its refusal is marked `repeat` and not shown.
`mergeClaimTokenLedger` records both kinds of settlement before the clear, so a merge whose clear
did not persist cannot turn into a false notice once the 45-minute proof has lapsed. The owed
notice lives in memory, so killing the app before the reload lands loses it; Sentry still has the
event with the anonymous uid. A definitive consumed-versus-expired answer needs the server change
tracked as GOO-545.

## 2026-09-15 — Queued takes follow the account a proven merge moved them into (GOO-526)

A successful `claim_anonymous_data` moved the anonymous journal into the permanent account, but the
transcription queue lives on the device and stamps each job with the account that recorded it.
Every take still queued under the anonymous uid stayed foreign to the live session: the drain
parked it, no card was shown, and Retry and Discard could not reach it. The WAV was on disk and
nothing in the app would ever admit it.

A merge now re-owns those takes, and only a proven merge does. `mergedTakeOwnerFor`
(`src/services/mergedTakeOwners.ts`) turns a redemption outcome into a `{from, to}` pair or refuses
one: the outcome must prove a commit (`merged`, or a `claim_not_found` this process can prove was
consumed); `from` must be the anonymous uid paired with this claim's token — held in the token
ledger for a claim this process minted, and in a token-paired SecureStore origin record for one a
later launch redeems; and `to` is the `expectedUid` that redeem named. A `claim_not_found` proven
consumed says only that some request committed, not which, so it moves takes only when every
request this process sent for that token named this same account. Without that check a merge whose
answer was lost could hand one person's audio to another.

The proven pair goes into a merged-owner list in AsyncStorage, loaded by the startup sweep, so a
kill between the merge and the queue write heals on the next launch instead of stranding. The queue
re-stamp, the cards and the drain all follow from that list. Submits do not: every one still names
the job's own `uid`, so the server's expected-caller and storage-prefix checks see exactly what they
saw before, and no re-owned take can be admitted under an account the client only inferred. Card
ownership does resolve through the list, which is what lets the worker's stale copy, or a discard
that captured the old owner, still update the card the user is looking at. A take the worker holds
when the merge lands keeps its card but is not queued a second time behind the worker.

JS only: no native module, no dependency, no `app.json` change, no migration, and no change to the
job record's shape. Measured before and after rather than assumed, the clean fingerprints are
unchanged — iOS `026428adf316bd30ca3b4816f4a0347640213f42`, Android
`7ac9243084d390ff9292d854452fc418d0c92128` — so this ships over the air to existing binaries.

Not fixed here: a merge whose response was lost and is retried in a later process still proves
nothing (GOO-545), takes already stranded by shipped bundles are not recovered, and a take in
flight during the merge can be transcribed or uploaded twice.

## 2026-09-19 — GOO-654 mobile disclosure and rights access

Cloud grant surfaces now describe transcription and downstream journal analysis using shared
copy. Consent records carry a disclosure version; an old or invalid stamp requires a fresh
recording-time grant. Privacy settings expose the health policy and rights-request channel;
the paywall links the canonical privacy policy. Corrected the privacy explainer's claim that
only the user can read data and its unavailable on-device promise. This does not implement
account-wide withdrawal or retroactively authorize pending jobs; release evidence remains in
the web surface's GOO-654-LAUNCH.md checklist.

Queued cloud recordings recheck stored consent before either upload path. A take without consent
for the current disclosure waits instead of failing: parked with its WAV, record and retry budget
untouched, checked once per drain pass, and re-queued when the next consent write lands (the
record-time prompt still asks). Pinned through the real queue harness in
`recordingConsentWait.test.ts`, both duration paths.

Consent is per account (GOO-654 review, Copilot): grants are keyed by uid, the record-time prompt
and the drain each ask about the account concerned, and a merged anonymous account's grant carries
to the takes it recorded (`mergedFrom`) but not to the destination's own. Only a grant given by
this build while no account is signed in is held unbound and assigned to the first account later
signed in; no pre-GOO-654 device-wide grant is migrated. Existing installs are re-prompted for
the current disclosure. The transcription engine choice stays device-wide. Fingerprint unchanged.

## 2026-09-19 — Recording popup polish

The global recording sheet now groups its live status with a larger, themed timer and
a labeled Stop control with a full platform touch target. A raised panel, quieter
outlined control, divider, and aligned prompt/reminder text clarify the hierarchy.
Existing detents, tab-bar clearance, recording callbacks, and screen-reader labels
remain unchanged. Timer, prompt, and reminder typography use the user's text scale. Expanded details
scroll beneath the pinned controls so long prompts remain readable.

PR review follow-up: bounded the expanded scroller with a flex parent and flex scroll
area, replacing the library view that injects absolute positioning. Added a layout
contract regression check to keep long prompts below the pinned recording controls.

## GOO-543 — Microphone denial keeps the journal readable

**Date**: 2026-09-19

Removed the journal-wide permission gate. The prompt pager and entry feed remain mounted;
only capture controls and the empty-feed record action are disabled. The former gate is now
an inline `MicrophoneAccess` recovery component shared by the journal and reflection errors.
It requests permission when the OS can ask, otherwise labels and opens Settings, and reports
failed hand-offs inline. A Settings microphone row opens the same device settings. Permission
state refreshes after a request and on foreground return, including revocation/read failure.

Regression checks cover denied-feed rendering, disabled free/prompt capture with working
paging, reflection recovery, settings-link failure, and grant/return refresh. JS-only: no
native configuration or dependency changes.

## GOO-539 — Wait for captured audio before saying Recording

**Date**: 2026-09-19

The recording sheet, reflection modal and journal card show an opening-mic state until the
first retained PCM buffer arrives. That buffer remains in the WAV; only then does the timer
start and the app announce recording. Startup cancellation, permission denial and timeout
release the start guard. A late init cannot reopen a timed-out stream, and a focus interruption
during opening stops without leaving a timer running. Native modules and configuration are
unchanged. Tests drive delayed init, delayed/no audio, cancellation, failure/retry and the
provider's opening controls.

## PR #456 — Cover the extracted transcription modules

**Date**: 2026-09-19

Added direct native-edge harnesses for whisper model preparation, durable queue persistence,
and the transcription drain after their extraction from the coverage-excluded recording
service. They cover cache/resume integrity, HTTP and storage failures, cancellation/timeouts,
queue rollback, consent/session changes, callback teardown, and safe uploaded-audio cleanup.
The existing discard, consent and retry harnesses continue exercising the integration paths.

Removed the unreachable inner download lock (all callers already share `contextInFlight`),
the unused worker-release initializer, and null fallbacks below the proven owner/storage
guards. No coverage exclusions or threshold changes; the extracted modules meet 100% on
statements, branches, functions and lines.

## PR #456 — Include recording lifecycle in the coverage gate

**Date**: 2026-09-20

Removed the `recording.ts` exclusion and added native-edge lifecycle tests covering startup,
permissions, audio focus, foreground transitions, limits, overlapping takes, storage errors
and startup queue recovery. The recording service now meets 100% statements, branches,
functions and lines.

The tests exposed a timer leak when audio focus interrupted microphone startup: lifecycle
hooks now register before the pending interruption stops the take. Reused timer cleanup
and removed a redundant generation check protected by the start lock.

## GOO-676 — Make cloud-consent waits actionable

**Date**: 2026-09-19

The drain publishes a consent-waiting pending card instead of leaving saved audio labelled
“Transcribing”. The top-bar peek and activity queue offer Review cloud transcription and
confirmed Discard. Accepting grants consent for the account that opened the prompt and resumes
the existing queue; declining preserves the audio, and neither action starts a fresh recording.
Sign-in refusal now names unfinished recordings and directs the user to the waiting card.
Regression checks cover queue parking/resume, card actions, account rotation and consent-write
failure. No upload gates or native dependencies changed.

## 2026-09-20 — Live recording waveform

The expanded recording popup shows a short history of actual microphone amplitude,
computed from the existing PCM chunks without changing capture or transcription.
Only the waveform refreshes at 10 Hz; stale readings become quiet after 500 ms.
Reduce Motion substitutes a text indicator refreshed once per second. Meter samples
are transient, and the display timer is removed when the sheet collapses or closes.
Added PCM, stale-signal, recording lifecycle, and waveform cleanup/motion checks.

## PR #458 — Sequence startup cancellation through microphone release

**Date**: 2026-09-20

Startup cancellation now awaits the existing idempotent capture stop, including Android's
stop-drain interval. The start lock remains held until that teardown finishes, preventing an
immediate retry from reinitializing the microphone before its previous release. The Android
regression test fails when cancellation resolves early and verifies a fresh take afterward.

Merged the recording extraction, full coverage gate, waveform and consent-waiting changes.
The old empty-capture finalization branch is obsolete: only a capture with a retained non-empty
PCM buffer can become live; silent startup follows the existing bounded startup failure path.

## GOO-538 — Recover on-device model preparation without redownloading

**Date**: 2026-09-20

Failed model preparation now retries on connectivity restoration or foreground return. Manual
retry waits one event-loop tick, letting the mic tap reveal the error before it is cleared.
Concurrent events are coalesced, and listener/timer cleanup prevents disabled or unmounted
hooks from restarting work. Native initialization retries once using the validated cached
model; opaque native failures preserve those bytes. HTTP/size validation still handles bad
downloads. Regression tests cover event recovery, teardown, progress, retry bounds and cache
preservation. No native dependencies or configuration changed.

## GOO-612 — Summary-only Session Prep generator

**Date**: 2026-09-20

Added a pure date-scoped packet generator with explicit summary fields, observed stance labels,
co-occurrence names, open prompts and an entry-count provenance footer. Every input read must
be complete and match the requested UTC window. Invalid counts, dates and missing text fail
closed. Raw entry and audio fields are never copied into the packet. Markdown rendering escapes
user text, and the structured result is available to a future PDF renderer. No UI, network,
sharing or native changes. Tests cover empty/sparse/large windows, incomplete reads and privacy.

## Refactor — Decompose journalStore into focused modules

**Date**: 2026-09-20

Extracted types, mappers, submit flow, pipeline snapshot logic, and pipeline watcher from
`journalStore.ts` into covered pure helpers (`journalStoreTypes`, `journalStoreHelpers`,
`journalStoreMappers`, `entrySubmitFlow`, `pipelineStatusUpdate`, `pipelineWatcher`). The store
file shrank from ~1981 to ~1207 lines while preserving behavior; `addEntry` and
`submitAudioEntry` now share one post-submit path. New unit tests cover the extracted modules.

## GOO-544 — Clarify anonymous recovery and export scope

**Date**: 2026-09-20

Settings now explains when a journal is not linked to a sign-in and shows “Sign in” for
an anonymous session's Sync & backup value instead of “On.” Unknown identity has separate
confirmation copy. Export and Privacy describe the file as currently loaded data, with an
explicit warning that older/unloaded records may be missing. The JSON carries its account
uid and `loaded-data` scope. This implements the ticket's copy option; no full-account
pagination was added. Regression checks cover account states, rendered recovery copy and
export disclosure/metadata.

## GOO-530 — Seed onboarding prompts on the launch that captures answers

**Date**: 2026-09-20

After successfully persisting onboarding answers, completion now invokes the existing
`maybeSeedOnboardingPrompts` gate in the background. Bootstrap remains the retry path for a
later launch. Failed profile writes do not seed stale answers, and failed or stalled network
requests do not block marking onboarding complete or entering the journal. Hook regression
tests cover save ordering, final-step/skip completion, persistence failure and network failure.

## 2026-09-20 — Wi-Fi model download admission (GOO-537)

- The shared model downloader checks connection type before initial filesystem changes and
  before each retry. Cellular, unknown, offline and unavailable readings defer with actionable
  copy; a complete cache still works offline. The preparation hook retries on connection-type
  changes, including cellular to Wi-Fi without an offline event.
- Onboarding discloses the 148 MB download. No native dependencies or config change.
- Expo Network does not report metered/expensive Wi-Fi, and legacy FileSystem has no
  `allowsCellularAccess` download option. This gates starting attempts, not native handover
  during an active transfer or metered-hotspot detection.

## 2026-09-21 — Centralize Live Activity teardown

The Live Activity module now uses one teardown helper for both normal completion and failure
recovery. Listener removal and all activity/token state reset together, so the next activity
always starts cleanly and registers a reused push token. Existing native-boundary regression
coverage verifies both paths.
# 2026-10-06 — GOO-953 PR review fixes

- The supportive system-edge display gate now uses the worker's full part-specific crisis
  vocabulary through a generated copy, preventing crisis-adjacent parts from reaching the UI.
- Mapper regressions cover third-person crisis phrases and preserve the benign idiom exception.

## Refactor — Isolate RevenueCat product loading

**Date**: 2026-10-06

Moved the product catalog retry cycle and its unavailable state from the RevenueCat provider into
`useRevenueCatProducts`. Account identity and purchase operations remain in the provider; setup,
retry, open-time refresh, cancellation and reporting behavior are unchanged. Existing provider
tests cover the cycle through the context seam.

## Refactor — Separate session presence probing

**Date**: 2026-10-17

Moved the persisted-session marker and fail-closed session-blob probe into `sessionPresence.ts`,
separate from the SecureStore read/write/remove adapter. The Supabase auth gate imports the probe
directly; existing unreadable-session tests continue to cover the migration and fresh-start flows.

## Refactor — Separate session-bind refresh scheduling

**Date**: 2026-10-18

Moved the owed session refresh slot and its bootstrap-time scheduling from the bind-session HTTP
adapter into `sessionBindRefresh.ts`. The adapter keeps re-exporting both operations for existing
callers; the session-bind suite now imports the scheduler directly and covers its session checks,
sign-in deferral and failure paths at the global 100% threshold.
