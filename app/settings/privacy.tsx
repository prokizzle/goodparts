import React, { useCallback, useRef, useState } from 'react';
import { Alert, Linking, TouchableOpacity, View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { Spacing } from '../../src/design-tokens/spacing';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { GoodPartsIcon, type GoodPartsIconName } from '../../src/components/GoodPartsIcon';
import { ChatGptConnectionCard } from '../../src/components/settings/ChatGptConnectionCard';
import { AnalyticsConsentRow } from '../../src/components/settings/AnalyticsConsentRow';
import { CollectionConsentRow } from '../../src/components/settings/CollectionConsentRow';
import { LegalNoticesRow } from '../../src/components/settings/LegalNoticesRow';

import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { HEALTH_PRIVACY_URL, PRIVACY_REQUEST_URL } from '../../src/services/cloudDisclosure';
import { getAccount, type Account } from '../../src/services/accountAuth';
import { forgetCloudConsent } from '../../src/services/transcriptionPreference';
import { noteAnalyticsProcessingWithdrawn } from '../../src/services/analyticsConsent';
import { syncConsentLedger } from '../../src/services/consentLedger';
import { ANONYMOUS_RETENTION_NOTE } from '../../src/components/settings/settingsConfig';
import {
  activeProcessingWithdrawal,
  withdrawalActionLabel,
  withdrawalScopeLabel,
  type ProcessingWithdrawal,
  type WithdrawalScope,
} from '../../src/services/processingWithdrawalState';

// Loaded on use, as before, but through require: jest cannot evaluate a dynamic import()
// without --experimental-vm-modules, which left this screen's privacy controls untested.
const loadJournal = () => require('../../src/supabase/journal') as typeof import('../../src/supabase/journal');

type PrivacyBlock = {
  icon: GoodPartsIconName;
  heading: string;
  body: string;
};

const BLOCKS: PrivacyBlock[] = [
  {
    icon: 'mic',
    heading: 'Your recordings',
    body: 'Cloud recordings go through Supabase to AssemblyAI’s EU processing endpoint, and our uploaded copy is deleted after handoff (best-effort). Our AssemblyAI account is opted out of its model-training program. Journal text is stored by Supabase and processed by our worker and analysed by AI models on Amazon Bedrock, both on Amazon Web Services (AWS) in the US East (N. Virginia) region, us-east-1. Our AWS account sets Amazon Bedrock’s data retention mode to none, under which Bedrock refuses any model that would need to store prompts or outputs, and model invocation logging is off, so our AWS account keeps no copy of them. AWS states that Amazon Bedrock does not use prompts or outputs to train models. We never use your journal to train AI.',
  },
  {
    icon: 'lock',
    heading: 'Encrypted in transit',
    body: 'Entries sync over an encrypted connection. Your account controls access; service providers process the data needed to run your journal.',
  },
  {
    icon: 'sparkles',
    heading: 'Your data, your call',
    body: 'You can export currently loaded journal data as JSON from Settings, then Export your data. Older or unloaded records may be missing.',
  },
  {
    // GOO-934: the GOO-898 retention rule, shown to everyone, since anyone can be anonymous.
    icon: 'hourglass',
    heading: 'Accounts that aren’t signed in',
    body: ANONYMOUS_RETENTION_NOTE,
  },
  {
    icon: 'alert',
    heading: 'No ads, no selling',
    body: 'GoodParts is funded by subscriptions. We never sell your data or show ads.',
  },
];

export default function PrivacyScreen() {
  const { colors, type } = useTheme();
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [withdrawals, setWithdrawals] = useState<ProcessingWithdrawal[]>([]);
  const [loadingWithdrawals, setLoadingWithdrawals] = useState(true);
  const [actionScope, setActionScope] = useState<WithdrawalScope | null>(null);
  const [withdrawalError, setWithdrawalError] = useState<string | null>(null);
  const refreshGeneration = useRef(0);

  const refreshWithdrawals = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    setLoadingWithdrawals(true);
    setWithdrawalError(null);
    try {
      const nextAccount = await getAccount();
      if (generation !== refreshGeneration.current) return;
      setAccount(nextAccount);
      // GOO-668: gate on the session's uid, not on signedIn. Anonymous journals are server
      // accounts too, and their owners hold the same withdrawal right without making an account.
      if (!nextAccount.uid) {
        setWithdrawals([]);
        return;
      }
      const { activeProcessingWithdrawals } = loadJournal();
      const nextWithdrawals = await activeProcessingWithdrawals(nextAccount.uid);
      if (generation === refreshGeneration.current) setWithdrawals(nextWithdrawals);
    } catch {
      if (generation === refreshGeneration.current) setWithdrawalError('We couldn’t load your account controls. Connect to the internet and try again.');
    } finally {
      if (generation === refreshGeneration.current) setLoadingWithdrawals(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void refreshWithdrawals();
  }, [refreshWithdrawals]));

  const changeWithdrawal = (scope: WithdrawalScope, active: boolean) => {
    const action = active ? 'restore' : 'withdraw';
    // Pinned to the uid this screen read and showed: the RPC refuses if the session has
    // since moved to another user (GOO-525), anonymous or not.
    const expectedUid = account?.uid ?? null;
    Alert.alert(
      `${active ? 'Restore' : 'Withdraw'} ${withdrawalScopeLabel(scope)}?`,
      active
        ? `New ${scope === 'collection' ? 'entries' : 'optional shares'} can resume after you restore ${withdrawalScopeLabel(scope)}.`
        : `This stops ${scope === 'collection' ? 'new collection and processing' : 'optional sharing'} for this account. Existing entries stay available; nothing is deleted and subscriptions are not cancelled.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: active ? 'Restore' : 'Withdraw',
          style: active ? 'default' : 'destructive',
          onPress: () => {
            void (async () => {
              if (!expectedUid) return;
              setActionScope(scope);
              setWithdrawalError(null);
              try {
                const { reinstateAccountProcessing, withdrawAccountProcessing } = loadJournal();
                if (action === 'restore') await reinstateAccountProcessing(scope, expectedUid);
                else {
                  await withdrawAccountProcessing(scope, expectedUid);
                  // GOO-776: analytics stops now, not at the next foreground (decision 034).
                  noteAnalyticsProcessingWithdrawn(expectedUid);
                  // GOO-893: the withdrawal revoked this account's consent in the server ledger;
                  // the device grant follows, so after a restore the next cloud take asks again.
                  if (scope === 'collection') await forgetCloudConsent(expectedUid);
                }
                await refreshWithdrawals();
                void syncConsentLedger(expectedUid);
              } catch {
                setWithdrawalError(`Couldn’t ${action} ${withdrawalScopeLabel(scope)}. Nothing was changed on this device.`);
              } finally {
                setActionScope(null);
              }
            })();
          },
        },
      ],
    );
  };

  const sharingWithdrawn = activeProcessingWithdrawal(withdrawals, 'optional_sharing') !== null;

  return (
    <SettingsScreen title="Privacy & data" subtitle="Your words stay yours">
      <SettingsCard>
        <View style={styles.cardBody}>
          <Text style={[type.headline, { color: colors.textPrimary }]}>Your privacy rights</Text>
          <Text style={[type.body, { color: colors.textSecondary }]}>Request access, a recipient list, correction, withdrawal of future collection or sharing, deletion, or an appeal. Account-wide requests are handled by our privacy team. Until withdrawal is confirmed, stop submitting entries. Do not include journal content or passwords in email.</Text>
          {/* GOO-668 C3: the in-app request, with a reference on the spot; email stays beside it. */}
          <TouchableOpacity activeOpacity={ActiveOpacity} accessibilityRole="button" onPress={() => router.push('/settings/privacy-request')} style={{ paddingVertical: Spacing.lg }}>
            <Text style={[type.body, { color: colors.primary }]}>Make a privacy request in the app</Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={ActiveOpacity} accessibilityRole="link" onPress={() => { void Linking.openURL(PRIVACY_REQUEST_URL).catch(() => Alert.alert('Privacy request', 'Email privacy@feelingmindful.com. Do not include journal content or passwords.')); }} style={{ paddingVertical: Spacing.lg }}>
            <Text style={[type.body, { color: colors.primary }]}>Email a privacy request instead</Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={ActiveOpacity} accessibilityRole="link" onPress={() => { void Linking.openURL(HEALTH_PRIVACY_URL).catch(() => Alert.alert('Consumer health privacy', HEALTH_PRIVACY_URL)); }} style={{ paddingVertical: Spacing.lg }}>
            <Text style={[type.body, { color: colors.primary }]}>Consumer health data privacy policy</Text>
          </TouchableOpacity>
          <Text selectable style={[type.caption, { color: colors.textSecondary }]}>privacy@feelingmindful.com</Text>
        </View>
      </SettingsCard>
      {/* GOO-901: any account that is not anonymous can hold a ChatGPT grant, an email sign-in
          included (deriveAccount sets signedIn only for Google and Apple). The card renders only
          when Auth lists a grant for the account. */}
      {account?.uid && !account.anonymous ? <ChatGptConnectionCard uid={account.uid} /> : null}
      <SettingsCard>
        <View style={styles.cardBody}>
          <Text style={[type.headline, { color: colors.textPrimary }]}>GoodParts controls</Text>
          <Text style={[type.body, { color: colors.textSecondary }]}>These controls are enforced by the server across your devices. They cover GoodParts and do not change our other apps; to withdraw for every app, email us. Withdrawal stops future activity; it does not delete existing entries or cancel a subscription.</Text>
          {loadingWithdrawals ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : null}
          {!loadingWithdrawals && !account?.uid ? (
            <TouchableOpacity accessibilityRole="button" activeOpacity={ActiveOpacity} onPress={() => router.push('/settings/sign-in')} style={styles.actionButton}>
              <Text style={[type.body, { color: colors.primary }]}>Sign in to manage account controls</Text>
            </TouchableOpacity>
          ) : null}
          {/* GOO-918: collection is a consent toggle. On grants (app_settings), reinstating a
              withdrawal first; off is the withdrawal below, which also forgets this device's grant.
              It stays mounted while the withdrawals load or fail to (withdrawn null): turning it
              off is offered, turning it on waits for them. */}
          {account?.uid ? (
            <CollectionConsentRow
              uid={account.uid}
              withdrawn={loadingWithdrawals || withdrawalError ? null : activeProcessingWithdrawal(withdrawals, 'collection') !== null}
              busy={actionScope !== null}
              onTurnOff={() => changeWithdrawal('collection', false)}
              onTurnedOn={() => {
                void refreshWithdrawals();
                void syncConsentLedger(account.uid as string);
              }}
            />
          ) : null}
          {!loadingWithdrawals && !withdrawalError && account?.uid ? (
            <View style={styles.controlRow}>
              <View style={styles.controlCopy}>
                <Text style={[type.body, { color: colors.textPrimary }]}>Optional sharing</Text>
                <Text style={[type.caption, { color: colors.textSecondary }]}>{sharingWithdrawn ? `Withdrawn: ${withdrawalScopeLabel('optional_sharing')}` : `Currently allowing ${withdrawalScopeLabel('optional_sharing')}`}</Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={ActiveOpacity}
                disabled={actionScope !== null}
                onPress={() => changeWithdrawal('optional_sharing', sharingWithdrawn)}
                style={[styles.actionButton, { borderColor: colors.hairline }, actionScope !== null && styles.disabled]}
              >
                <Text style={[type.caption, { color: colors.primary }]}>{withdrawalActionLabel('optional_sharing', sharingWithdrawn)}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {/* GOO-969: analytics, granted and revoked here. Any withdrawal in force also stops it
              (decision 034), so the toggle is off and held while one is. It stays mounted while the
              withdrawals load or fail to (paused null): turning it off needs no network, only
              turning it on waits for them. */}
          {account?.uid ? (
            <AnalyticsConsentRow
              uid={account.uid}
              paused={loadingWithdrawals || withdrawalError ? null : withdrawals.some((row) => row.reinstatedAt === null)}
            />
          ) : null}
          {/* GOO-914: where legal notices go, with the consent to send them by email. */}
          {account?.uid ? <LegalNoticesRow uid={account.uid} /> : null}
          {withdrawalError ? <Text style={[type.caption, { color: colors.errorText }]}>{withdrawalError}</Text> : null}
        </View>
      </SettingsCard>
      {BLOCKS.map((block) => (
        <SettingsCard key={block.heading}>
          <View style={styles.cardBody}>
            <View style={styles.headingRow}>
              {/* GOO-438: icon pairs with the heading beside it — accentText
                  (accent icons were 1.98:1 on the light surface card). */}
              <GoodPartsIcon name={block.icon} size={22} color={colors.accentText} />
              <Text style={[type.headline, styles.heading, { color: colors.textPrimary }]}>
                {block.heading}
              </Text>
            </View>
            <Text style={[type.body, { color: colors.textSecondary }]}>{block.body}</Text>
          </View>
        </SettingsCard>
      ))}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  cardBody: { padding: Spacing.xl },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginBottom: Spacing.sm },
  heading: { flex: 1 },
  loader: { marginTop: Spacing.lg },
  controlRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingTop: Spacing.lg },
  controlCopy: { flex: 1, gap: Spacing.xs },
  actionButton: { paddingVertical: Spacing.md, paddingHorizontal: Spacing.lg, borderWidth: 1, borderRadius: 10 },
  disabled: { opacity: 0.5 },
});
