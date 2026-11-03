import { ReactNativeLegal } from 'react-native-legal';
import React, { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { View, Text, ScrollView, StyleSheet, Modal, Linking, Alert, TouchableOpacity, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import Constants from 'expo-constants';
import Purchases from 'react-native-purchases';
import { useTheme } from '../../src/theme/ThemeContext';
import { Typography } from '../../src/design-tokens/typography';
import { confirmDestructive } from '../../src/components/primitives/confirmDestructive';
import { SettingsRow, type SettingsRowProps } from '../../src/components/settings/SettingsRow';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { accountBackupStatus, SETTINGS_SECTIONS, type SettingsRowConfig } from '../../src/components/settings/settingsConfig';
import { deletionFullyConfirmed } from '../../src/services/audioPurgeOutcome';
import { formatSubscription } from '../../src/components/settings/subscriptionDisplay';
import { useJournalStore } from '../../src/store/journalStore';
import { useRevenueCat } from '../../src/revenuecat/provider';
import { ENTITLEMENT_ID } from '../../src/revenuecat/config';
import { isPurchaseUserCancelled } from '../../src/revenuecat/errors';
import { manageSubscriptionFallback } from '../../src/revenuecat/storeCopy';
import { createLinkTaps } from '../../src/services/openExternalLink';
import { PaywallView } from '../../src/components/PaywallView';
import { trackPurchaseRestored } from '../../src/services/funnelMetrics';
import { entitlementProductIdentifier } from '../../src/services/funnelEventProps';
import { getReminders, formatReminderSummary, DEFAULT_REMINDERS } from '../../src/services/reminderPreferences';
import { getAppLock, DEFAULT_APP_LOCK } from '../../src/services/appLockPreferences';
import { getAppearance, DEFAULT_APPEARANCE, type ThemeScheme, type TextSize } from '../../src/services/appearancePreferences';
import {
  getAccount,
  signOut as accountSignOut,
  deleteAccount as accountDeleteAccount,
  accountDeleteBlockedReason,
  AccountDeleteBlockedError,
  AuthCancelledError,
  type Account,
  SIGNED_OUT,
  ACCOUNT_IDENTITY_UNKNOWN,
} from '../../src/services/accountAuth';
import { deleteAccountCopy, partialDeletionMessage } from '../../src/components/settings/deleteAccountCopy';
import { returnToStart } from '../../src/navigation/returnToStart';
import { authRowState, deleteRowState } from '../../src/components/settings/accountRows';
import {
  cloudTranscriptionEnabled,
  ON_DEVICE_TRANSCRIPTION_SELECTABLE,
} from '../../src/services/transcription/registry';
import { cachedTranscriptionPreference } from '../../src/services/transcriptionPreference';
import { isEyesClosedRecordingEnabled } from '../../src/services/eyesClosedMode';
import { isReadPromptsAloudEnabled, subscribeReadPromptsAloud } from '../../src/services/readPromptsAloudMode';
import type { TranscriptionChoice } from '../../src/services/transcriptionPreferenceState';
import { hitSlopToReach, Radius, Shadow, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { ModalSafeArea } from '../../src/components/securityNotice/ModalSafeArea';

// The back touchable hugs the '‹' glyph, whose advance width (~12pt at fontSize 34)
// is far narrower than the nominal 34 icon box; height is the 34 lineHeight. The
// replaced hand-rolled 12pt slop only reached ~36pt of effective width.
// Bare '‹' glyph: ~14.5pt on iOS/SF but ~10.4pt in Roboto — 10 is the
// conservative cross-platform width floor.
const BACK_SLOP = hitSlopToReach(10, 34);

// Feedback goes to the support centre, not an email address. The similarly named app domain
// belongs to an unrelated third party (wiki: goodparts-name-collision), so a mailto there
// would send users' feedback to a stranger.
const HELP_URL = 'https://feelingmindful.com/support';
const SCHEME_LABEL:Record<ThemeScheme, string> = { light: 'Light', dark: 'Dark', system: 'System' };
const SIZE_LABEL: Record<TextSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors, scheme, type } = useTheme();
  const entries = useJournalStore((s) => s.entries);
  const parts = useJournalStore((s) => s.parts);
  const uid = useJournalStore((s) => s.uid);
  const { isPro, customerInfo, restorePurchases, refreshCustomerInfo } = useRevenueCat();

  // Held in a ref, not read directly in the focus effect: it is a context value, and a
  // provider that returns a new function identity per render would otherwise make an effect
  // that writes state re-run on its own write.
  const refreshCustomerInfoRef = useRef(refreshCustomerInfo);
  refreshCustomerInfoRef.current = refreshCustomerInfo;

  const [account, setAccount] = useState<Account>(SIGNED_OUT);
  // SIGNED_OUT is a placeholder, not an answer: uid is available synchronously for a signed-in
  // user while getAccount() is still in flight, and that pair reads as "anonymous journal".
  // Nothing derived from `account` may judge the session until the fetch lands (GOO-544).
  //
  // Cleared at the START of every focus refresh, not keyed to uid: linkIdentity upgrades an
  // anonymous user in place and KEEPS THE SAME UID, so the refocus after that sign-in renders
  // the stale signed-out account against an unchanged uid — the same false notice, with
  // nothing in the identity to notice it by.
  const [accountResolved, setAccountResolved] = useState(false);
  const [reminderSummary, setReminderSummary] = useState('Off');
  const [appLockOn, setAppLockOn] = useState(false);
  const [curiosityWidgetOn, setCuriosityWidgetOn] = useState(false);
  const [textSize, setTextSize] = useState<TextSize>('medium');
  // The transcription choice lives in a module cache (not AsyncStorage-loaded here), so
  // mirror it into state and refresh on focus — otherwise the row subtitle can stay stale
  // after the sub-screen changes it without any other focus-loaded value changing.
  const [transcriptionChoice, setTranscriptionChoice] = useState<TranscriptionChoice | null>(
    cachedTranscriptionPreference().choice,
  );
  const [eyesClosedEnabled, setEyesClosedEnabled] = useState(false);
  // A synchronous cache with its own subscription, so the row is right the moment the sub-screen saves.
  const readAloudEnabled = useSyncExternalStore(subscribeReadPromptsAloud, isReadPromptsAloudEnabled, isReadPromptsAloudEnabled);
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Reload everything sourced from AsyncStorage / RevenueCat each time the screen
  // regains focus, so values reflect edits made in the sub-screens.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setAccountResolved(false);
      // Synchronous cache read — reflects a choice changed in the transcription sub-screen.
      setTranscriptionChoice(cachedTranscriptionPreference().choice);
      // Each read falls back to its default so one rejected AsyncStorage call
      // can't blank the whole screen.
      Promise.all([
        getAccount().catch(() => ACCOUNT_IDENTITY_UNKNOWN),
        getReminders().catch(() => DEFAULT_REMINDERS),
        getAppLock().catch(() => DEFAULT_APP_LOCK),
        getAppearance().catch(() => DEFAULT_APPEARANCE),
      ]).then(([acc, rem, lock, appearance]) => {
        if (!active) return;
        setAccount(acc);
        setAccountResolved(true);
        setReminderSummary(formatReminderSummary(rem));
        setAppLockOn(lock.enabled);
        void import('../../src/services/curiosityWidget')
          .then(({ getCuriosityWidgetEnabled }) => getCuriosityWidgetEnabled())
          .then(setCuriosityWidgetOn)
          .catch(() => setCuriosityWidgetOn(false));
        setTextSize(appearance.textSize);
        setEyesClosedEnabled(isEyesClosedRecordingEnabled());
      });
      refreshCustomerInfoRef.current().catch(() => {});
      return () => {
        active = false;
      };
      // `uid` only. The effect SETS state, so anything unstable in this list re-triggers it on
      // its own state write and spins: refreshCustomerInfo comes from context and is read
      // through a ref for exactly that reason. `uid` is here because an identity change has to
      // refetch rather than leave the previous account rendered against the new one.
    }, [uid]),
  );

  // A link that cannot open says so and hands over the address, instead of the tap
  // doing nothing. Web pages try the in-app browser, then the system browser (GOO-587).
  // Only the latest tap on the screen can alert: an earlier tap's failure can land after a
  // later tap has opened the page.
  const [linkTaps] = useState(() => createLinkTaps());
  // Cancelled when Settings loses focus, not only on unmount: the tab navigator keeps this
  // screen mounted behind other tabs and the settings sub-screens, where a late failure would
  // alert over the next screen. The focus cleanup also runs on unmount. The in-app browser is
  // presented natively and does not blur the screen, so the tap that opened it still reports.
  useFocusEffect(useCallback(() => linkTaps.cancel, [linkTaps]));
  const openWebLink = useCallback(
    (url: string, failureTitle: string, failureMessage: string) => {
      void linkTaps.open(url).then((outcome) => {
        if (outcome === 'failed') Alert.alert(failureTitle, failureMessage);
      });
    },
    [linkTaps],
  );

  // Store URLs stay on Linking, so the store app can claim them. An in-app browser
  // would show the store's website instead.
  const openStoreLink = useCallback((url: string, failureTitle: string, failureMessage: string) => {
    Linking.openURL(url).catch(() => Alert.alert(failureTitle, failureMessage));
  }, []);

  const handleManageSubscription = useCallback(async () => {
    if (!isPro) {
      setPaywallVisible(true);
      return;
    }
    try {
      await Purchases.showManageSubscriptions();
    } catch {
      // Store-specific wording and, on Android, a way through to Play's subscriptions
      // page (GOO-497).
      const fallback = manageSubscriptionFallback(Platform.OS);
      Alert.alert(
        fallback.title,
        fallback.message,
        fallback.url
          ? [
              { text: 'Not now', style: 'cancel' },
              {
                text: 'Open Google Play',
                onPress: () =>
                  openStoreLink(fallback.url!, 'Couldn’t open Google Play', `Open ${fallback.url} in your browser.`),
              },
            ]
          : undefined,
      );
    }
  }, [isPro, openStoreLink]);

  // Synchronous: `restoring` lands a render late, and a second tap must not run a second restore.
  const restoringRef = useRef(false);
  const handleRestore = useCallback(async () => {
    if (restoringRef.current) return;
    restoringRef.current = true;
    setRestoring(true);
    try {
      const info = await restorePurchases();
      // restorePurchases resolves even when nothing was restored — only claim
      // success if the entitlement is actually active afterward.
      const restored = info.entitlements.active[ENTITLEMENT_ID];
      if (restored) {
        trackPurchaseRestored(entitlementProductIdentifier(restored));
        Alert.alert('Restore complete', 'Your purchases have been restored.');
      } else {
        Alert.alert('No purchases found', 'No active subscription was found to restore.');
      }
    } catch (e) {
      if (!isPurchaseUserCancelled(e)) Alert.alert('Restore failed', 'Restore could not be completed. Please try again.');
    } finally {
      restoringRef.current = false;
      setRestoring(false);
    }
  }, [restorePurchases]);

  const signOutNow = useCallback(async () => {
    try {
      const next = await accountSignOut();
      setAccount(next);
      // Clear in-memory journal state immediately (same as account deletion), then
      // bootstrap a fresh anonymous session. initialize() alone left stale pending
      // transcription cards from the signed-out user on screen.
      useJournalStore.getState().reset();
    } catch {
      // Not reset() here: whether the user is still signed in depends on where signOut
      // failed. auth-js removes the local session and emits SIGNED_OUT even when the server
      // rejects the revoke, and the store's auth subscription has already cleared in that
      // case; a failure earlier than that leaves the account in place. The bootstrap below
      // loads whichever session actually survived (GOO-556).
      //
      // Refresh the screen's own account state for the same reason. When auth-js removed the
      // session before rejecting, this screen would otherwise keep rendering the user as
      // signed in and offering sign-out again. A failed read keeps what is shown, since then
      // there is no better answer to show.
      setAccount(await getAccount().catch(() => account));
      Alert.alert('Sign-out failed', 'We couldn’t sign you out. Please try again.');
    }
    await useJournalStore.getState().initialize();
  }, [account]);

  const handleAuth = useCallback(() => {
    if (!account.signedIn) {
      router.push('/settings/sign-in');
      return;
    }
    // Signing out drops this device's session and clears the journal on screen;
    // an anonymous user cannot get back to it, so it confirms first.
    confirmDestructive({
      title: 'Sign out?',
      message: 'Your journal will be cleared from this device until you sign in again.',
      confirmLabel: 'Sign out',
      onConfirm: () => void signOutNow(),
    });
  }, [account.signedIn, router, signOutNow]);

  const handleDeleteAccount = useCallback(() => {
    const blocked = accountDeleteBlockedReason(account);
    if (blocked) {
      Alert.alert('Cannot delete yet', blocked);
      return;
    }
    // Signed out still means "has data" — the bootstrap keeps an anonymous user, so
    // someone who never signed in still has entries on the server (GOO-376).
    // An Apple-linked account on iPhone sees Apple's sheet after confirming, so the dialog says so
    // first (GOO-837). Android skips that revoke, so it says nothing there.
    const copy = deleteAccountCopy(account.signedIn, {
      appleConfirm: Platform.OS === 'ios' && account.appleLinked === true,
    });
    Alert.alert(
      copy.dialogTitle,
      copy.dialogMessage,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: copy.confirmLabel,
          style: 'destructive',
          onPress: () =>
            void (async () => {
              try {
                const deletion = await accountDeleteAccount(account);
                setAccount(SIGNED_OUT);
                // The deletion succeeded either way — the account and every row are gone.
                // But if the audio purge could not confirm itself, say so rather than
                // letting the silent success stand for both (GOO-670).
                if (!deletionFullyConfirmed(deletion)) {
                  Alert.alert(copy.partialTitle, partialDeletionMessage(copy, deletion));
                }
                // Clear the deleted user's in-memory data immediately, THEN re-bootstrap
                // as a fresh anon user — so even if initialize() fails (transient network)
                // the just-deleted data can't linger on screen. Land on a clean slate.
                useJournalStore.getState().reset();
                await useJournalStore.getState().initialize();
                // Onboarding as the only screen: nothing to go Back to (goodparts-auq).
                returnToStart(router);
              } catch (error) {
                // Cancelling Apple's confirmation sheet is the user backing out: nothing was
                // deleted, and it is not a failure, so it gets no copy at all (GOO-837).
                if (error instanceof AuthCancelledError) return;
                // The server-side re-check inside deleteAccount() can block after the
                // dialog opened (network dropped), and so can a failed Sign in with Apple revoke
                // (GOO-837). Surface that reason with the same
                // "Cannot delete yet" copy as the pre-dialog check; anything else is a
                // genuine delete failure. Same copy object as the confirmation: telling
                // someone who just confirmed "Delete My Data" that we could not delete
                // their ACCOUNT names a thing they do not believe they have (GOO-376).
                if (error instanceof AccountDeleteBlockedError) {
                  Alert.alert('Cannot delete yet', error.message);
                  return;
                }
                Alert.alert(copy.failureTitle, copy.failureMessage);
              }
            })(),
        },
      ],
    );
  }, [account, router]);

  const ent = customerInfo?.entitlements.active[ENTITLEMENT_ID];
  const sub = formatSubscription({
    isPro,
    // On Play the product id is the subscription alone; the plan is its base plan.
    productIdentifier: ent ? entitlementProductIdentifier(ent) : null,
    expirationDate: ent?.expirationDate ?? null,
  });

  // Per-row dynamic enrichment keyed off SettingsRowConfig.key.
  const resolveRow = (row: SettingsRowConfig): SettingsRowProps => {
    const base = { icon: row.icon, iconColor: row.iconColor, title: row.title, subtitle: row.subtitle, value: row.value, badge: row.badge };
    const nav = row.route ? () => router.push(row.route!) : undefined;
    switch (row.key) {
      case 'microphone':
        return {
          ...base,
          onPress: () => void Linking.openSettings().catch(() =>
            Alert.alert('Couldn’t open Settings', 'Open your device Settings, find GoodParts, and manage microphone access there.'),
          ),
        };
      case 'reminders':
        return { ...base, subtitle: reminderSummary, onPress: nav };
      case 'eyes-closed':
        return { ...base, subtitle: eyesClosedEnabled ? 'On' : 'Off', onPress: nav };
      case 'read-aloud':
        return { ...base, subtitle: readAloudEnabled ? 'On' : 'Off', onPress: nav };
      case 'theme':
        return { ...base, value: SCHEME_LABEL[scheme], onPress: nav };
      case 'display':
        return { ...base, value: SIZE_LABEL[textSize], onPress: nav };
      case 'sync':
        return { ...base, value: accountBackupStatus(account, uid, accountResolved).value };
      case 'applock':
        return { ...base, value: appLockOn ? 'On' : 'Off', onPress: nav };
      case 'curiosity-widget':
        return { ...base, value: curiosityWidgetOn ? 'On' : 'Off', onPress: nav };
      case 'subscription':
        return { ...base, subtitle: sub.subtitle, badge: sub.badge, onPress: handleManageSubscription };
      case 'restore':
        return { ...base, subtitle: restoring ? 'Restoring…' : undefined, onPress: handleRestore };
      case 'feedback':
        return {
          ...base,
          onPress: () =>
            openWebLink(HELP_URL, 'Couldn’t open support', `Visit ${HELP_URL} in your browser to contact support.`),
        };
      case 'licenses':
        return { ...base, onPress: () => ReactNativeLegal.launchLicenseListScreen('Open-source licenses') };
      case 'help':
        return {
          ...base,
          onPress: () => openWebLink(HELP_URL, 'Couldn’t open help', `Visit ${HELP_URL} in your browser.`),
        };
      case 'auth': {
        const auth = authRowState(account, accountResolved);
        return {
          ...base,
          title: auth.title,
          subtitle: auth.subtitle,
          destructive: auth.destructive,
          onPress: auth.action ? handleAuth : undefined,
        };
      }
      case 'transcription':
        return {
          ...base,
          subtitle: transcriptionChoice === 'onDevice' ? 'Private · on-device' : 'Cloud',
          onPress: nav,
        };
      case 'delete-account': {
        const del = deleteRowState(account, accountResolved, accountDeleteBlockedReason(account));
        return {
          ...base,
          title: del.title,
          subtitle: del.subtitle,
          destructive: true,
          onPress: del.enabled ? handleDeleteAccount : undefined,
        };
      }
      default:
        return { ...base, onPress: nav };
    }
  };

  const backupNotice = accountBackupStatus(account, uid, accountResolved).notice;
  const initial = (account.name?.[0] ?? 'G').toUpperCase();
  const profileName = account.signedIn ? account.name ?? 'Your account' : 'Your journal';
  const version = Constants.expoConfig?.version ?? '2.0';

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Raw insets, not appTopBarContentOffset: Settings is a root Stack screen, outside
          the tab group, so neither the app bar nor the tab bar is above or below it
          (goodparts-0fa). The bottom matches SettingsScreen, which its sub-screens use. */}
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.xxxl * 2 }}>
        <View style={styles.header}>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => router.back()}
            hitSlop={BACK_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <GoodPartsIcon name="chevronLeft" size={34} color={colors.textSecondary} style={styles.backChevron} />
          </TouchableOpacity>
          <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>SETTINGS</Text>
        </View>

        <View
          style={[
            styles.profileCard,
            { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
          ]}
        >
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
            <Text style={[styles.avatarText, { color: colors.textOnPrimary }]}>{initial}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[type.title2, { color: colors.textPrimary }]}>{profileName}</Text>
            <Text
              numberOfLines={1}
              style={[type.caption, styles.profileCounts, { color: colors.textSecondary }]}
            >
              {entries.length} {entries.length === 1 ? 'entry' : 'entries'} · {parts.length}{' '}
              {parts.length === 1 ? 'part' : 'parts'}
            </Text>
            {backupNotice ? (
              <Text style={[type.caption, styles.profileCounts, { color: colors.textSecondary }]}>{backupNotice}</Text>
            ) : null}
          </View>
          {/* GOO-438: the pill FILL stays an accent tint, but Pro/Free is
              informational text and its paired sparkle matches that ink —
              accentDeep measured 2.82:1 on the light surface, so both move to
              accentText (5.36:1 on the composited accent+'2e' tint). */}
          <View style={[styles.planPill, { backgroundColor: colors.accent + '2e' }]}>
            {isPro ? <GoodPartsIcon name="sparkles" size={11} color={colors.accentText} /> : null}
            <Text style={[type.microLabel, { color: colors.accentText }]}>{isPro ? 'Pro' : 'Free'}</Text>
          </View>
        </View>

        {SETTINGS_SECTIONS.map((section, sIdx) => (
          <View style={styles.section} key={sIdx}>
            {section.title ? (
              <Text style={[type.microEyebrow, styles.sectionTitle, { color: colors.textSecondary }]}>{section.title.toUpperCase()}</Text>
            ) : null}
            <View style={[styles.sectionCard, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}>
              {section.rows
                .filter((row) => row.key !== 'curiosity-widget' || Platform.OS === 'ios')
                // The transcription engine choice only matters when cloud is enabled AND
                // on-device is selectable. Off in either direction there is nothing to
                // switch between, and a row that opens a one-option screen is worse than
                // no row (GOO-574).
                .filter(
                  (row) =>
                    row.key !== 'transcription' ||
                    (cloudTranscriptionEnabled() && ON_DEVICE_TRANSCRIPTION_SELECTABLE),
                )
                .map((row, rIdx, rows) => {
                  const p = resolveRow(row);
                  return <SettingsRow key={row.key} {...p} last={rIdx === rows.length - 1} />;
                })}
            </View>
            {section.footer ? (
              <Text style={[styles.sectionFooter, { color: colors.textMuted }]}>{section.footer}</Text>
            ) : null}
          </View>
        ))}

        <Text style={[styles.footer, { color: colors.textMuted }]}>
          GoodParts · Version {version} · From Feeling Mindful Labs
        </Text>
      </ScrollView>

      <Modal
        visible={paywallVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setPaywallVisible(false)}
      >
        {/* Its own window, above any security notice banner: the real top inset (GOO-913). */}
        <ModalSafeArea>
          <PaywallView source="settings" presentation="pageSheet" onDismiss={() => setPaywallVisible(false)} />
        </ModalSafeArea>
      </Modal>
    </View>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.xxl, paddingBottom: Spacing.lg },
  backChevron: { fontSize: 34, lineHeight: 34, marginTop: -6 },
  profileCard: {
    marginHorizontal: Spacing.screenHorizontal,
    marginBottom: Spacing.xl,
    padding: Spacing.cardPadding,
    borderRadius: Radius.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: 0.5,
    ...Shadow.cardWarm,
  },
  avatar: { width: 48, height: 48, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: Typography.title2.fontFamily, fontSize: 22 },
  profileCounts: { marginTop: Spacing.xs, fontStyle: 'italic', fontVariant: ['tabular-nums'] },
  planPill: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, borderRadius: Radius.pill },
  section: { marginBottom: Spacing.xl, paddingHorizontal: Spacing.lg },
  sectionTitle: { paddingLeft: Spacing.xs, marginBottom: Spacing.sm },
  sectionCard: { borderRadius: Radius.lg, overflow: 'hidden', borderWidth: 0.5 },
  sectionFooter: { fontFamily: Typography.caption.fontFamily, fontSize: 12, lineHeight: 17, paddingHorizontal: Spacing.sm, paddingTop: Spacing.sm },
  footer: { fontFamily: Typography.caption.fontFamily, fontSize: 11, textAlign: 'center', paddingVertical: Spacing.lg },
});
