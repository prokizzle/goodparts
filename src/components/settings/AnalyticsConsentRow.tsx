import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { hitSlopToReach, Spacing } from '../../design-tokens/spacing';
import { analyticsConsentState, onAnalyticsConsentChange } from '../../services/analyticsConsent';
import {
  grantAnalyticsConsent,
  pendingAnalyticsIntent,
  revokeAnalyticsConsent,
} from '../../services/analyticsConsentActions';
import type { AnalyticsIntent } from '../../services/analyticsIntentState';
import { AnalyticsConsentSheet } from '../consent/AnalyticsConsentSheet';
import {
  ANALYTICS_ROW_TITLE,
  analyticsRowCaption,
  analyticsSwitchDisabled,
  analyticsToggleOn,
} from './analyticsConsentRowState';

const SWITCH_SLOP = hitSlopToReach(51, 31);

interface AnalyticsConsentRowProps {
  /** The account the screen shows; every answer is recorded for it. */
  uid: string;
  /**
   * A processing withdrawal is in force for the account: off, and not switchable. `null` while the
   * screen has not read the account's withdrawals (loading, or offline): it can be turned off, not on.
   */
  paused: boolean | null;
}

/**
 * Privacy & data's analytics toggle (GOO-969). Turning it on shows the signed disclosure and its
 * two equal answers, and only Allow grants. Turning it off revokes at once: capture stops before
 * the ledger is even asked (analyticsConsentActions.revokeAnalyticsConsent).
 */
export function AnalyticsConsentRow({ uid, paused }: AnalyticsConsentRowProps) {
  const { colors, type } = useTheme();
  const [state, setState] = useState(analyticsConsentState);
  const [pending, setPending] = useState<AnalyticsIntent | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const refreshPending = useCallback(async () => {
    setPending(await pendingAnalyticsIntent(uid));
  }, [uid]);

  useEffect(() => {
    void refreshPending();
    return onAnalyticsConsentChange((next) => {
      setState(next);
      void refreshPending();
    });
  }, [refreshPending]);

  const settle = async (saved: boolean) => {
    setFailed(!saved);
    setState(analyticsConsentState());
    await refreshPending();
    setBusy(false);
  };

  const allow = async () => {
    setBusy(true);
    const saved = await grantAnalyticsConsent(uid, 'app_settings');
    setAsking(false);
    await settle(saved);
  };

  const turnOff = async () => {
    setBusy(true);
    // Off at once, while the revoke is stored and sent.
    setPending({ kind: 'revoke', at: Date.now() });
    await settle(await revokeAnalyticsConsent(uid));
  };

  const inputs = { state, pending, paused, failed };
  const on = analyticsToggleOn(inputs);

  return (
    <View style={styles.row}>
      <View style={styles.copy}>
        <Text style={[type.body, { color: colors.textPrimary }]}>{ANALYTICS_ROW_TITLE}</Text>
        <Text style={[type.caption, { color: failed ? colors.errorText : colors.textSecondary }]}>
          {analyticsRowCaption(inputs)}
        </Text>
      </View>
      <Switch
        value={on}
        onValueChange={(next) => (next ? setAsking(true) : void turnOff())}
        disabled={analyticsSwitchDisabled(inputs, busy)}
        accessibilityLabel={ANALYTICS_ROW_TITLE}
        accessibilityHint={on ? 'Turns analytics off and stops sending.' : 'Shows what is sent, then asks.'}
        hitSlop={SWITCH_SLOP}
        trackColor={{ false: colors.switchTrackOff, true: colors.primary }}
        thumbColor={colors.switchThumb}
        ios_backgroundColor={colors.switchTrackOff}
      />
      <AnalyticsConsentSheet
        visible={asking}
        busy={busy}
        onAllow={() => void allow()}
        onNotNow={() => setAsking(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingTop: Spacing.lg },
  copy: { flex: 1, gap: Spacing.xs },
});
