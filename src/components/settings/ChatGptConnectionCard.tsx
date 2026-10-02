import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { SettingsCard } from './SettingsScreen';
import { disconnectChatGpt, loadChatGptGrants } from '../../services/chatgptConnection';
import {
  CHATGPT_COPY,
  connectionStatusCopy,
  disconnectOutcomeCopy,
  type ChatGptGrant,
} from '../../services/chatgptConnectionState';

type Grants = readonly [ChatGptGrant, ...ChatGptGrant[]];

function hasGrant(grants: readonly ChatGptGrant[]): grants is Grants {
  return grants.length > 0;
}

/**
 * GOO-901: Disconnect for an account that has connected ChatGPT, revoking every ChatGPT OAuth grant
 * through Supabase Auth. The account is `uid`, the one the privacy screen read and showed; the
 * disconnect refuses if the session has since moved to another.
 *
 * The connector is off (GOO-862), so the card must not advertise it: it renders only once Auth
 * lists at least one grant for the account, and renders nothing while it checks, when the check
 * fails, or when there is no grant. After a disconnect it stays for the rest of the visit to show
 * how that ended; the next focus re-reads the grants, and with none left it is gone.
 */
export function ChatGptConnectionCard({ uid }: { uid: string }) {
  const { colors, type } = useTheme();
  // null while checking and after a failed check: both render nothing.
  const [grants, setGrants] = useState<Grants | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ message: string; isError: boolean } | null>(null);
  const generation = useRef(0);
  // The account the card shows now. A disconnect started for another account is dropped when it
  // ends, so its outcome never reaches an account that holds no grant.
  const currentUid = useRef(uid);

  useEffect(() => {
    currentUid.current = uid;
    setOutcome(null);
    setBusy(false);
  }, [uid]);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setGrants(null);
    try {
      const listed = await loadChatGptGrants(uid);
      if (current === generation.current) setGrants(hasGrant(listed) ? listed : null);
    } catch {
      // Hidden, not an error: a failed check cannot show a connection the connector no longer
      // offers, and the next focus checks again.
    }
  }, [uid]);

  useFocusEffect(useCallback(() => {
    setOutcome(null);
    void refresh();
  }, [refresh]));

  const disconnect = async () => {
    const startedFor = uid;
    const stillShown = () => currentUid.current === startedFor;
    setBusy(true);
    setOutcome(null);
    try {
      const result = await disconnectChatGpt(startedFor);
      if (!stillShown()) return;
      setOutcome(disconnectOutcomeCopy(result));
      await refresh();
    } finally {
      if (stillShown()) setBusy(false);
    }
  };

  const confirmDisconnect = () => {
    Alert.alert(CHATGPT_COPY.confirmTitle, CHATGPT_COPY.confirmBody, [
      { text: CHATGPT_COPY.confirmCancel, style: 'cancel' },
      { text: CHATGPT_COPY.confirmAction, style: 'destructive', onPress: () => void disconnect() },
    ]);
  };

  if (grants === null && outcome === null) return null;

  return (
    <SettingsCard>
      <View style={styles.cardBody}>
        <Text style={[type.headline, { color: colors.textPrimary }]}>{CHATGPT_COPY.heading}</Text>
        {grants ? (
          <>
            <Text style={[type.body, { color: colors.textSecondary }]}>{connectionStatusCopy(grants)}</Text>
            {/* Outlined in the label's colour: the faint hairline used elsewhere is far below the
                3:1 a control's boundary needs. */}
            <TouchableOpacity
              accessibilityLabel={CHATGPT_COPY.disconnect}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy, busy }}
              activeOpacity={ActiveOpacity}
              disabled={busy}
              onPress={confirmDisconnect}
              style={[styles.actionButton, { borderColor: colors.errorText }, busy && styles.disabled]}
            >
              <View style={styles.buttonRow}>
                {busy ? <ActivityIndicator accessibilityLabel={CHATGPT_COPY.busy} color={colors.errorText} size="small" /> : null}
                <Text style={[type.caption, { color: colors.errorText }]}>{CHATGPT_COPY.disconnect}</Text>
              </View>
            </TouchableOpacity>
          </>
        ) : null}
        {outcome ? (
          <Text accessibilityLiveRegion="polite" style={[type.caption, { color: outcome.isError ? colors.errorText : colors.textSecondary }]}>
            {outcome.message}
          </Text>
        ) : null}
      </View>
    </SettingsCard>
  );
}

const styles = StyleSheet.create({
  cardBody: { padding: Spacing.xl, gap: Spacing.md },
  actionButton: { alignSelf: 'flex-start', paddingVertical: Spacing.md, paddingHorizontal: Spacing.lg, borderWidth: 1, borderRadius: 10 },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  disabled: { opacity: 0.5 },
});
