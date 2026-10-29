import { useCallback, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Linking, StyleSheet, Text, TouchableOpacity, View, type ScrollViewInstance } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { Radius, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { SettingsCard, SettingsGroupLabel, SettingsScreen } from '../../src/components/settings/SettingsScreen';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { InlineError } from '../../src/components/primitives';
import { PRIVACY_REQUEST_URL } from '../../src/services/cloudDisclosure';
import { getAccount } from '../../src/services/accountAuth';
import { useJournalStore } from '../../src/store/journalStore';
import { useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import {
  PRIVACY_EMAIL,
  PRIVACY_REQUEST_COPY,
  formatPrivacyDate,
  privacyRequestFailureCopy,
  privacyRequestKindTitle,
  privacyRequestNextStep,
  privacyRequestOptions,
  privacyRequestReceiptLine,
  privacyRequestReceivedAnnouncement,
  privacyRequestReplyLine,
  privacyRequestRequester,
  privacyRequestStatus,
  type PrivacyRequester,
} from '../../src/services/privacyRequestCopy';
import {
  accountIsUnreadable,
  blockedOffersRetry,
  canSendPrivacyRequest,
  privacyRequestPanel,
  reloadAfterSubmitFailure,
  type PrivacyRequestBlock,
} from '../../src/services/privacyRequestScreenState';
import type {
  PrivacyRequestFailure,
  PrivacyRequestKind,
  PrivacyRequestReceipt,
  PrivacyRequestSummary,
} from '../../src/supabase/privacyRequestRpc';

// Loaded on use through require, as privacy.tsx loads journal: jest cannot evaluate a dynamic
// import() without --experimental-vm-modules.
const loadService = () => require('../../src/supabase/privacyRequests') as typeof import('../../src/supabase/privacyRequests');

const OPTIONS_LABEL = 'What would you like us to do?';

function openPrivacyEmail() {
  void Linking.openURL(PRIVACY_REQUEST_URL).catch(() =>
    Alert.alert('Privacy request', `Email ${PRIVACY_EMAIL}. Don’t include journal content or passwords.`),
  );
}

/**
 * GOO-668 C3: file a privacy rights request from the app and get its reference on the spot. The
 * reference and receipt time shown after sending ARE the acknowledgement; the server stamps the
 * request acknowledged at receipt. Every rule about what to show lives in
 * src/services/privacyRequestScreenState.ts and privacyRequestCopy.ts.
 */
export default function PrivacyRequestScreen() {
  const { colors, type } = useTheme();
  const [uid, setUid] = useState<string | null>(null);
  const [requester, setRequester] = useState<PrivacyRequester>('account');
  const [loading, setLoading] = useState(true);
  const [accountUnreadable, setAccountUnreadable] = useState(false);
  const [requests, setRequests] = useState<PrivacyRequestSummary[]>([]);
  const [listFailure, setListFailure] = useState<PrivacyRequestFailure | null>(null);
  const [kind, setKind] = useState<PrivacyRequestKind | null>(null);
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<PrivacyRequestReceipt | null>(null);
  const [submitFailure, setSubmitFailure] = useState<PrivacyRequestFailure | null>(null);
  const generation = useRef(0);
  // React state alone lets two taps that land before a re-render both send, filing two requests.
  const inFlight = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Advanced when the session's account changes, so a send that started under the old account
  // never shows its receipt under the new one (the GOO-556 pattern for mounted screens).
  const accountEpoch = useRef(0);
  const storeUid = useJournalStore((state) => state.uid);

  const loadRequests = useCallback(async (expectedUid: string) => {
    const current = ++generation.current;
    const result = await loadService().listPrivacyRequests(expectedUid);
    if (current !== generation.current) return;
    if (result.ok) {
      setRequests(result.value);
      setListFailure(null);
    } else {
      setListFailure(result.failure);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setAccountUnreadable(false);
    try {
      const account = await getAccount();
      if (accountIsUnreadable(account)) {
        setAccountUnreadable(true);
        return;
      }
      const accountUid = account.uid ?? null;
      setUid(accountUid);
      setRequester(privacyRequestRequester(account));
      if (accountUid) await loadRequests(accountUid);
    } catch {
      setAccountUnreadable(true);
    } finally {
      setLoading(false);
    }
  }, [loadRequests]);

  const resetForAccountChange = useCallback(() => {
    accountEpoch.current += 1;
    generation.current += 1;
    setUid(null);
    setReceipt(null);
    setRequests([]);
    setListFailure(null);
    setKind(null);
    setSubmitFailure(null);
    void load();
  }, [load]);
  useResetOnAccountChange(storeUid, resetForAccountChange);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const send = async () => {
    if (inFlight.current || !uid || !canSendPrivacyRequest(kind, sending)) return;
    inFlight.current = true;
    const epoch = accountEpoch.current;
    setSending(true);
    setSubmitFailure(null);
    try {
      const result = await loadService().submitPrivacyRequest(kind, uid);
      if (epoch !== accountEpoch.current) return;
      if (result.ok) {
        setReceipt(result.value);
        setKind(null);
        // The receipt replaces the form near the top; bring it into view and say it out loud.
        scrollRef.current?.scrollTo?.({ y: 0, animated: true });
        AccessibilityInfo.announceForAccessibility(privacyRequestReceivedAnnouncement(result.value.ref));
        await loadRequests(uid);
        return;
      }
      setSubmitFailure(result.failure);
      const copy = privacyRequestFailureCopy(result.failure);
      AccessibilityInfo.announceForAccessibility(`${copy.title}. ${copy.body}`);
      if (reloadAfterSubmitFailure(result.failure)) await loadRequests(uid);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const panel = privacyRequestPanel({ loading, accountUnreadable, uid, listFailure });

  const failureCard = (failure: PrivacyRequestBlock, onRetry?: () => void) => {
    const copy = privacyRequestFailureCopy(failure);
    return (
      <SettingsCard>
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.cardBody}>
          <Text style={[type.headline, { color: colors.textPrimary }]}>{copy.title}</Text>
          <Text style={[type.body, { color: colors.textSecondary }]}>{copy.body}</Text>
          {onRetry ? (
            <TouchableOpacity accessibilityRole="button" activeOpacity={ActiveOpacity} onPress={onRetry} style={styles.link}>
              <Text style={[type.body, { color: colors.primary }]}>Try again</Text>
            </TouchableOpacity>
          ) : null}
          {copy.offerEmail ? (
            <TouchableOpacity accessibilityRole="link" activeOpacity={ActiveOpacity} onPress={openPrivacyEmail} style={styles.link}>
              <Text style={[type.body, { color: colors.primary }]}>Email the privacy team</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </SettingsCard>
    );
  };

  return (
    <SettingsScreen title="Privacy request" subtitle="Ask us about your data" scrollRef={scrollRef}>
      <SettingsCard>
        <View style={styles.cardBody}>
          <Text style={[type.body, { color: colors.textPrimary }]}>{PRIVACY_REQUEST_COPY.intro}</Text>
          <Text style={[type.body, { color: colors.textSecondary }]}>{PRIVACY_REQUEST_COPY.timeline}</Text>
          <Text style={[type.body, { color: colors.textSecondary }]}>{PRIVACY_REQUEST_COPY.neverAsk}</Text>
        </View>
      </SettingsCard>

      {receipt ? (
        <SettingsCard>
          <View accessibilityRole="summary" style={styles.cardBody}>
            <Text style={[type.headline, { color: colors.textPrimary }]}>Request received</Text>
            <Text style={[type.caption, { color: colors.textSecondary }]}>Your reference</Text>
            <Text selectable style={[type.headline, { color: colors.textPrimary }]}>{receipt.ref}</Text>
            <Text style={[type.body, { color: colors.textSecondary }]}>{privacyRequestReceiptLine(receipt)}</Text>
            <Text style={[type.body, { color: colors.textSecondary }]}>{privacyRequestNextStep(receipt.kind, requester)}</Text>
            <Text style={[type.body, { color: colors.textSecondary }]}>{PRIVACY_REQUEST_COPY.keepReference}</Text>
            <Text style={[type.body, { color: colors.textSecondary }]}>{privacyRequestReplyLine(requester)}</Text>
            <TouchableOpacity accessibilityRole="button" activeOpacity={ActiveOpacity} onPress={() => setReceipt(null)} style={styles.link}>
              <Text style={[type.body, { color: colors.primary }]}>Make another request</Text>
            </TouchableOpacity>
          </View>
        </SettingsCard>
      ) : null}

      {panel.kind === 'loading'
        ? <ActivityIndicator accessibilityLabel="Loading your requests" color={colors.primary} style={styles.loader} />
        : null}
      {panel.kind === 'blocked'
        ? failureCard(panel.failure, blockedOffersRetry(panel.failure) ? () => { void load(); } : undefined)
        : null}

      {panel.kind === 'form' && !receipt ? (
        <>
          <SettingsGroupLabel>{OPTIONS_LABEL}</SettingsGroupLabel>
          <SettingsCard>
            <View accessibilityRole="radiogroup" accessibilityLabel={OPTIONS_LABEL}>
              {privacyRequestOptions(requester).map((option, index) => {
                const selected = option.kind === kind;
                return (
                  <TouchableOpacity
                    key={option.kind}
                    activeOpacity={ActiveOpacity}
                    onPress={() => { setKind(option.kind); setSubmitFailure(null); }}
                    disabled={sending}
                    accessibilityRole="radio"
                    accessibilityLabel={`${option.title}. ${option.detail}`}
                    accessibilityState={{ checked: selected, disabled: sending }}
                    style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline }]}
                  >
                    <View style={styles.rowText}>
                      <Text style={[type.body, { color: colors.textPrimary }]}>{option.title}</Text>
                      <Text style={[type.footnote, { color: colors.textSecondary }]}>{option.detail}</Text>
                    </View>
                    {selected ? <GoodPartsIcon name="check" size={16} color={colors.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </SettingsCard>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Send request"
            accessibilityState={{ disabled: !canSendPrivacyRequest(kind, sending), busy: sending }}
            activeOpacity={ActiveOpacity}
            disabled={!canSendPrivacyRequest(kind, sending)}
            onPress={() => { void send(); }}
            style={[styles.sendButton, { backgroundColor: colors.primary }, !canSendPrivacyRequest(kind, sending) && styles.disabled]}
          >
            {sending
              ? <ActivityIndicator accessibilityLabel="Sending" color={colors.textOnPrimary} />
              : <Text style={[type.headline, { color: colors.textOnPrimary }]}>Send request</Text>}
          </TouchableOpacity>
          {submitFailure ? failureCard(submitFailure) : null}
        </>
      ) : null}

      {panel.kind === 'form' ? (
        <>
          {listFailure === 'failed' ? (
            <InlineError
              message="We couldn’t load your earlier requests."
              onRetry={uid ? () => { void loadRequests(uid); } : undefined}
              style={styles.error}
            />
          ) : null}
          {requests.length > 0 ? (
            <>
              <SettingsGroupLabel>Your requests</SettingsGroupLabel>
              <SettingsCard>
                {requests.map((request, index) => (
                  <View
                    key={request.ref}
                    accessible
                    style={[styles.row, styles.historyRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline }]}
                  >
                    <Text style={[type.body, { color: colors.textPrimary }]}>{privacyRequestKindTitle(request.kind)}</Text>
                    <Text selectable style={[type.footnote, { color: colors.textSecondary }]}>
                      {`${request.ref} · received ${formatPrivacyDate(request.receivedAt)}`}
                    </Text>
                    <Text style={[type.footnote, { color: colors.textSecondary }]}>{privacyRequestStatus(request)}</Text>
                  </View>
                ))}
              </SettingsCard>
            </>
          ) : null}
        </>
      ) : null}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  cardBody: { padding: Spacing.xl, gap: Spacing.sm },
  link: { paddingVertical: Spacing.md },
  loader: { marginTop: Spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.lg, paddingHorizontal: Spacing.xl },
  rowText: { flex: 1, gap: Spacing.xs },
  historyRow: { flexDirection: 'column', alignItems: 'flex-start', gap: Spacing.xs },
  sendButton: { marginTop: Spacing.lg, paddingVertical: Spacing.lg, borderRadius: Radius.md, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  error: { marginTop: Spacing.md },
});
