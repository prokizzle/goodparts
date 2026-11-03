import { useEffect, useMemo, useRef } from "react";
import { AppState, Platform } from "react-native";
import {
  Stack,
  useRouter,
  useNavigationContainerRef,
  useRootNavigationState,
} from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import * as Sentry from "@sentry/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { RevenueCatProvider } from "../src/revenuecat/provider";
import { ThemeProvider } from "../src/theme/ThemeContext";
import { ThemedStatusBar } from "../src/theme/ThemedStatusBar";
import { RecordingProvider } from "../src/components/recording/RecordingProvider";
import { HomePromptOptionsProvider } from "../src/components/journal/HomePromptOptionsProvider";
import { ReminderQuestionSync } from "../src/components/notifications/ReminderQuestionSync";
import { useJournalStore } from "../src/store/journalStore";
import { createEntryPushTapRouter } from "../src/services/entryPushTapRouter";
import {
  observeEntryNotificationResponses,
  restoreScheduledReminders,
  setupNotifications,
} from "../src/services/notifications";
import { syncPushTokenToServer } from "../src/services/pushTokenSync";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { useFontGate } from "../src/hooks/useFontGate";
import { useOTAUpdates } from "../src/hooks/useOTAUpdates";
import { useKillSwitches } from "../src/hooks/useKillSwitches";
import { supabaseReachability } from "../src/services/supabaseReachability";
import { journalForegroundRetry } from "../src/services/journalForegroundRetry";
import { AppLockGate } from "../src/components/AppLockGate";
import { isRunningInExpoGo } from "expo";
import { loadTranscriptionPreference } from "../src/services/transcriptionPreference";
import { loadEyesClosedRecordingPreference } from "../src/services/eyesClosedPreferences";
import { loadReadPromptsAloudPreference } from "../src/services/readPromptsAloudPreference";
import { createForegroundReload } from "../src/services/foregroundReload";
import { useNetworkStatus } from "../src/hooks/useNetworkStatus";
import {
  addAppBreadcrumb,
  beforeBreadcrumb,
  beforeSendEvent,
  beforeSendTransactionEvent,
  buildSentryIntegrations,
  navigationIntegration,
  resolveSentryDsn,
  SENTRY_SAMPLE_RATES,
  shouldReportToSentry,
} from "../src/services/sentry";
import { testLabTags, type AndroidBuildConstants } from "../src/services/testLabDevice";
import { bindAppSentryUser } from "../src/services/sentryUserBinding";
import { configurePostHog } from "../src/services/posthog";
import { useAppOpenedMetric } from "../src/hooks/useAppOpenedMetric";
import {
  ForegroundHandoffPresenter,
  ForegroundHandoffProvider,
} from "../src/components/foregroundHandoff/ForegroundHandoff";
import { PendingMergeFailurePresenter } from "../src/components/mergeClaim/PendingMergeFailurePresenter";
import { SecurityNoticeFrame } from "../src/components/securityNotice/SecurityNoticeFrame";
import {
  DELETE_REVIEW_OPTIONS,
  LAUNCH_EXIT_OPTIONS,
  MORE_WAYS_SHEET_OPTIONS,
  RELATIONSHIP_SHEET_OPTIONS,
} from "../src/components/navigation/stackTransitions";
import { AnalyticsClaimPrompt } from "../src/components/consent/AnalyticsClaimPrompt";

// Without a DSN (e.g. running the dev client against local Metro, which doesn't
// load the EAS-only EXPO_PUBLIC_SENTRY_DSN) the native SDK can't connect and
// captureException throws "cannot connect to sentry native sdk". Disable Sentry
// entirely in that case so it stays a no-op instead of crashing app flows.
//
// Resolved per platform (GOO-498): one shared DSN filed Android crashes under
// goodparts-ios. Android prefers EXPO_PUBLIC_SENTRY_DSN_ANDROID and falls back to the
// shared value, so an Android build without the new variable behaves exactly as before.
const sentryDsn = resolveSentryDsn(Platform.OS, {
  shared: process.env.EXPO_PUBLIC_SENTRY_DSN,
  android: process.env.EXPO_PUBLIC_SENTRY_DSN_ANDROID,
});

// A DSN is necessary but not sufficient (GOO-692): a development or simulator build that
// happens to carry one otherwise reports into the production project alongside shipped
// installs. Gating `enabled` rather than only `beforeSend` also covers the native side,
// whose crashes are persisted by the native SDK and sent on the next launch without passing
// through a JS callback. Set EXPO_PUBLIC_SENTRY_ENABLE_IN_DEV=1 to report from a dev build
// on purpose.
const sentryEnabled =
  !!sentryDsn && shouldReportToSentry(__DEV__, process.env.EXPO_PUBLIC_SENTRY_ENABLE_IN_DEV);

Sentry.init({
  dsn: sentryDsn,
  enabled: sentryEnabled,
  debug: __DEV__,
  environment: __DEV__ ? "development" : "production",
  enableAutoSessionTracking: true,
  sessionTrackingIntervalMillis: 30000,
  // Traces and profiles at 5%, replay off in both modes (GOO-865); SENTRY_SAMPLE_RATES says why.
  ...SENTRY_SAMPLE_RATES,
  // Never attach a screenshot to error events — this is a mental-health journaling
  // app, so a crash on an entry screen would ship the user's private writing to a
  // third party (Sentry). Session replay is off for the same reason.
  attachScreenshot: false,
  // No view hierarchy either: from @sentry/react-native 8 it carries iOS accessibility
  // identifiers whatever sendDefaultPii says (GOO-1079). Off by default; stated so it cannot drift.
  attachViewHierarchy: false,
  // No IP address, cookies or request headers on events (GOO-891). Off by default in
  // @sentry/react-native 8.x, which has no dataCollection option; stated so it cannot drift.
  sendDefaultPii: false,
  attachStacktrace: true,
  enableNativeCrashHandling: sentryEnabled,
  enableNative: sentryEnabled,
  enableNativeFramesTracking: sentryEnabled && !isRunningInExpoGo(),
  maxBreadcrumbs: 100,
  integrations: (defaults) => buildSentryIntegrations(defaults),
  beforeBreadcrumb,
  // Belt and braces alongside `enabled` above: an event constructed before init settles, or
  // by a path that re-enables the client, still has to pass the same rule. This replaces two
  // narrower dev-only drops — a Jest guard and the stale-dev-build "native module missing"
  // crashes (GOODPARTS-IOS-P / -T) — each of which was this rule applied to one symptom.
  // Every event that passes is scrubbed of content first (GOO-865): PostgREST `details` and
  // `hint`, and any key on the content denylist in src/services/sentryScrub.ts.
  beforeSend(event) {
    return beforeSendEvent(event, __DEV__, process.env.EXPO_PUBLIC_SENTRY_ENABLE_IN_DEV);
  },
  // Transactions skip beforeSend; at a 5% trace rate some are sent, so they are scrubbed too.
  beforeSendTransaction(event) {
    return beforeSendTransactionEvent(event);
  },
});
// Google Play's pre-launch devices are tagged, not dropped (GOO-1112): alert rules leave out
// `test_lab:true`. Scope tags are synced to the native SDK, so native crash reports carry them too.
// Set after init, not on the init options' scope, which the privacy contract keeps empty (GOO-1016).
Sentry.setTags(testLabTags(Platform.OS, Platform.constants as AndroidBuildConstants));

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootLayout() {
  const router = useRouter();
  const navigationRef = useNavigationContainerRef();
  const rootNavigationState = useRootNavigationState();
  useOTAUpdates();
  // The server's kill switches (GOO-1019): the stored copy at launch, then a read once a session
  // exists, on every foreground and on reconnect. The recording, paywall and cloud-voice gates
  // read them synchronously (services/killSwitches.ts).
  useKillSwitches();
  // The funnel's app_opened: a cold start once per process, then each resume (GOO-776). Sent
  // only with analytics consent; configurePostHog below builds no client without it.
  useAppOpenedMetric();

  useEffect(() => {
    if (navigationRef?.current) {
      navigationIntegration.registerNavigationContainer(navigationRef);
    }
  }, [navigationRef, rootNavigationState]);

  const [fontsLoaded, fontError] = useFonts({
    "DMSerifDisplay-Regular": require("../assets/fonts/DMSerifDisplay-400.ttf"),
    "DMSans-Regular": require("../assets/fonts/DMSans-400.ttf"),
    "DMSans-Bold": require("../assets/fonts/DMSans-700.ttf"),
  });
  // Opens when the fonts settle, or after a timeout if they hang (GOO-549).
  const fontsReady = useFontGate(fontsLoaded, fontError);

  // Subscribed before initialize() below, so the first anonymous sign-in at launch is seen as
  // it happens. From then on the store's uid moves at every auth swap rather than trailing it
  // until the next bootstrap — the property every session-scoped write depends on (GOO-556).
  const watchAuthSession = useJournalStore((s) => s.watchAuthSession);
  useEffect(() => watchAuthSession(), [watchAuthSession]);

  const initialize = useJournalStore((s) => s.initialize);
  useEffect(() => {
    initialize();
    void configurePostHog();
    // Hydrate the transcription-preference cache before the first recording so the
    // synchronous engine selector (getActiveTranscriber) sees the user's choice.
    void loadTranscriptionPreference();
    void loadEyesClosedRecordingPreference().catch(() => {});
    void loadReadPromptsAloudPreference().catch(() => {});
    Promise.resolve(setupNotifications()).catch(() => {});
    // Mints the token AND sends it to the server, which nothing did before — a token
    // was minted on every launch and thrown away, so the pipeline had no way to reach a
    // closed app (GOO-355). Swallows everything: a missing token costs a completion
    // notification, never a launch.
    Promise.resolve(syncPushTokenToServer()).catch(() => {});
    Promise.resolve(restoreScheduledReminders()).catch(() => {});
  }, [initialize]);

  // loadAll swallows its own errors — it records the failure as `error` in the store and
  // resolves — and initialize() is the only other caller, mounted once. So a failed load
  // leaves the journal empty or stale until the next COLD launch, which on a phone is days.
  // Retry it on the next resume, the same way the push-token sync below is retried.
  const loadAll = useJournalStore((s) => s.loadAll);
  const retryFailedLoad = useMemo(
    () =>
      // What it asks and runs lives in journalForegroundRetry.ts: loadAll for a failed load with a
      // session, initialize() after a bootstrap that heard nothing back, uid or not (GOO-1160).
      createForegroundReload(
        journalForegroundRetry({
          getState: () => useJournalStore.getState(),
          lastBootstrapUnreachable: () => supabaseReachability.lastBootstrapUnreachable(),
          initialize: () => initialize(),
          loadAll: () => loadAll(),
        }),
      ),
    [loadAll, initialize],
  );

  // A deferred merge claim lives one hour on the server, and a cold launch used to be its only
  // retry, so an app that was merely backgrounded let it expire and stranded the journal it was
  // carrying (GOO-523). The retry and its follow-ups live in the store, so these triggers and the
  // bootstrap feed one chain; serialising it against the sign-in is auth.ts's claim gate.
  const retryPendingMerge = useJournalStore((s) => s.retryPendingMerge);

  // The launch-time sync never prompts (GOO-489), so a user who grants notifications
  // later — in system Settings, or on iOS after a denial — would otherwise stay
  // unregistered until the next cold start. Re-run on every return to the foreground;
  // it is a getPermissionsAsync read plus a de-duped registration, so the common
  // "nothing changed" case costs nothing on the wire.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      Promise.resolve(syncPushTokenToServer()).catch(() => {});
      // Same listener rather than its own: all three are "re-check what a cold start checked".
      // Independent calls, not chained: a slow claim redeem must not hold up the load retry, and
      // the store's load sequencer settles any overlap between the two. The healthy case is a gate
      // check plus one SecureStore read for the claim and one synchronous store read for the load,
      // which is what makes it cheap enough to run on every resume.
      void retryPendingMerge();
      void retryFailedLoad();
    });
    return () => sub.remove();
  }, [retryFailedLoad, retryPendingMerge]);

  // A merge usually defers because the network dropped, and a user who stays in the app never
  // produces an 'active' event, so the network coming back is a trigger too. Only the
  // offline-to-online edge retries. A network that stays connected but fails produces no edge;
  // that case is covered by the follow-ups an attempt schedules for itself (mergeClaimRetry.ts).
  const online = useNetworkStatus();
  const wasOnline = useRef(online);
  useEffect(() => {
    const reconnected = !wasOnline.current && online;
    wasOnline.current = online;
    if (reconnected) void retryPendingMerge();
  }, [online, retryPendingMerge]);

  useEffect(() => {
    if (!rootNavigationState?.key) return;
    // An outcome-only push (GOO-866) is resolved against the loaded journal; the router
    // waits (bounded) for a cold start's first load and lets a second tap replace the first.
    const tapRouter = createEntryPushTapRouter(useJournalStore, (route) => router.push(route));
    const stopObserving = observeEntryNotificationResponses(tapRouter.route);
    return () => {
      tapRouter.dispose();
      stopObserving();
    };
  }, [rootNavigationState?.key, router]);

  useEffect(() => {
    if (!fontsReady) return;
    SplashScreen.hideAsync().catch((e: unknown) => {
      addAppBreadcrumb("splash", "hideAsync failed", { error: e instanceof Error ? e.message : String(e) }, "warning");
    });
  }, [fontsReady]);

  // Sentry's user is an app-scoped random id, never the Supabase uid (GOO-1016): one per account
  // per install, cleared on sign-out and replaced on an account change. sentryUser.ts says why.
  useEffect(() => bindAppSentryUser(useJournalStore, Sentry.setUser), []);

  if (!fontsReady) return null;

  return (
    <ErrorBoundary>
      {/* react-native-gesture-handler needs its root view above every gesture consumer,
          and it must carry flex:1 or descendants collapse to zero height.
          Inside ErrorBoundary, not outside: a render error anywhere below — including in
          the gesture root itself — is then caught and shown as our fallback. The boundary
          REPLACES its children when it does that, so the gesture root is unmounted while
          the fallback is up; that is fine only because ErrorFallback renders plain RN
          (View/Text/TouchableOpacity) and consumes no gesture-handler component. If the
          fallback ever gains one, this must move outside the boundary. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <ThemeProvider>
          {/* Status-bar icon tint follows the resolved in-app scheme, not the system's
              uiMode (GOO-487). */}
          <ThemedStatusBar />
          <RevenueCatProvider>
            <SafeAreaProvider>
              <ForegroundHandoffProvider>
                <AppLockGate>
                  {/* Wraps the WHOLE stack, not just the tabs (GOO-394).
                  `entry`, `part` and `mention` are root-level Stack.Screens — siblings of
                  `(tabs)`, not children — so a provider mounted in the tabs layout does not
                  reach them. Anything on those screens calling useRecording() throws.
                  It also fixes a quieter bug: the recording sheet renders inside this
                  provider, so while it lived under `(tabs)` a take started on the journal
                  lost its sheet the moment the user pushed a detail screen on top — no
                  timer, and no stop control anywhere, which is the exact failure the sheet
                  was built to prevent. Inside AppLockGate so the mic flow does not
                  initialise behind a locked app (a take still running when the app locks
                  gets its stop control on the lock screen instead, GOO-738), and inside
                  RevenueCat/SafeArea/Theme because it consumes all three. */}
                  <RecordingProvider>
                    {/* The in-app security notice (GOO-913) sits above every screen, after
                    unlock, and takes the safe-area top so nothing below is covered. The toast
                    presenter is inside it so a handoff sits under the banner, not over it. */}
                    <SecurityNoticeFrame>
                    {/* Home's prompt options, built once for the app (GOO-725). Around the whole
                    stack, like RecordingProvider, because `prompt` is a root-level screen: home
                    and the prompt screen must read one instance, or a card can open a question
                    other than the one it showed. */}
                    <HomePromptOptionsProvider>
                    {/* The question reminder follows home's questions (GOO-585). */}
                    <ReminderQuestionSync />
                    <Stack screenOptions={{ headerShown: false }}>
                    {/* First, so the remount after an App lock unlock starts here and checks onboarding,
                    not on the journal (GOO-1108; rootStackInitialRouteContract.test.ts). */}
                    <Stack.Screen name="index" />
                    {/* Leaving the splash fades rather than pushes: Home and onboarding replace
                    the launch, they are not a step into it (goodparts-avw, MOT-02). */}
                    <Stack.Screen name="(tabs)" options={LAUNCH_EXIT_OPTIONS} />
                    <Stack.Screen name="onboarding" options={LAUNCH_EXIT_OPTIONS} />
                    <Stack.Screen
                      name="activity"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="entry"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* The review after a single-entry delete (GOO-1041), from the "Entry deleted"
                    receipt. Rises like a sheet but is a pushed card, not a modal: its rows open
                    part management and person detail, which must land above it. It leaves the way
                    it came, down, and a swipe down dismisses it (goodparts-avw, MOT-03). */}
                    <Stack.Screen
                      name="entry-delete-review"
                      options={DELETE_REVIEW_OPTIONS}
                    />
                    {/* Sheets as native form sheets (goodparts-i4h). Their callers keep a
                    `visible` prop; src/components/sheets/sheetBridge.ts carries the props. */}
                    <Stack.Screen name="more-ways" options={MORE_WAYS_SHEET_OPTIONS} />
                    <Stack.Screen
                      name="relationship-picker"
                      options={RELATIONSHIP_SHEET_OPTIONS}
                    />
                    <Stack.Screen
                      name="part"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="mention"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="insight"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* The whole journal, from "See all" under home's Recent strip. The screen
                    draws its own header, like every screen here; the title names it to the
                    navigator (the back menu, the web tab). */}
                    <Stack.Screen
                      name="history"
                      options={{ animation: "slide_from_right", title: "Your journal" }}
                    />
                    <Stack.Screen
                      name="prompt"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* A part Visit (GOO-609). Pushed, not a modal: Reflect opens its record
                    sheet over this screen, and every screen that opens that sheet is a pushed
                    route, none a modal one. */}
                    <Stack.Screen
                      name="visit"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* A self-finding practice (GOO-706), from home. Pushed, like the Visit. */}
                    <Stack.Screen
                      name="self-finding"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen name="system" options={{ animation: "slide_from_right" }} />
                    {/* Both sides of a polarized pair (GOO-979), from the system view. Pushed. */}
                    <Stack.Screen
                      name="both-sides"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* Ask your journal (GOO-788), from home. Pushed, like self-finding. */}
                    <Stack.Screen
                      name="ask"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* Bringing in past writing (GOO-784, GOO-621), from home. Pushed, like the
                    letter. */}
                    <Stack.Screen
                      name="import"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* An unsent letter (GOO-787), from home, part or person detail. Pushed, like
                    the Visit: its Record opens the recording sheet over it. */}
                    <Stack.Screen
                      name="letter"
                      options={{ animation: "slide_from_right" }}
                    />
                    {/* Settings is a root Stack screen, not a tab. A hidden tab
                    (href: null) broke on expo-router 58, which redirects a focused
                    hidden tab to the first visible one: the gear blinked and landed on
                    the journal (goodparts-0fa; settingsRouteContract.test.ts). Its
                    sub-screens are nested route names with no settings/_layout. */}
                    <Stack.Screen
                      name="settings/index"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/reminders"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/parts"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/part/[id]"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/theme"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/display"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/privacy"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/privacy-request"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/legal-notices"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/app-lock"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/export"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/transcription"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/eyes-closed"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/read-prompts-aloud"
                      options={{ animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="settings/sign-in"
                      options={{ presentation: "modal" }}
                    />
                    </Stack>
                    </HomePromptOptionsProvider>
                    {/* GOO-969: the one analytics ask after a claim carried an anonymous grant
                    in. After unlock, above every screen; it waits for onboarding to finish. */}
                    <AnalyticsClaimPrompt />
                    <ForegroundHandoffPresenter />
                    <PendingMergeFailurePresenter />
                    </SecurityNoticeFrame>
                  </RecordingProvider>
                </AppLockGate>
              </ForegroundHandoffProvider>
            </SafeAreaProvider>
          </RevenueCatProvider>
        </ThemeProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

export default Sentry.wrap(RootLayout);
