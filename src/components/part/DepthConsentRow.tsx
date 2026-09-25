import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { USE_SUPABASE } from '../../supabase/config';
import { useJournalStore } from '../../store/journalStore';
import { getPartDepthConsent, setPartDepthConsent } from '../../supabase/journal';
import {
  DEPTH_CONSENT_COPY,
  DEPTH_CONSENT_COPY_REVIEWED,
  depthConsentControl,
  type DepthConsentState,
  type DepthConsentStatus,
} from '../../data/depthConsent';

interface DepthConsentRowProps {
  partId: string;
  /** Whether the copy has passed GOO-711. Tests pass it; the app uses the flag. */
  reviewed?: boolean;
}

/**
 * The per-part "go deeper" control (GOO-745). It renders nothing, and reads nothing, while
 * DEPTH_CONSENT_COPY_REVIEWED is false (GOO-711). The app's stance note sits under it.
 */
export function DepthConsentRow({ partId, reviewed = DEPTH_CONSENT_COPY_REVIEWED }: DepthConsentRowProps) {
  const { colors, type } = useTheme();
  const uid = useJournalStore((s) => s.uid);
  const [state, setState] = useState<DepthConsentState>({ kind: 'loading' });
  const enabled = reviewed && USE_SUPABASE;
  // Which part, for which account, this row is showing. A read or a save that finishes after the
  // row moved on (another part, or an account change) must not write its answer into the new one.
  const scope = `${uid ?? ''}:${partId}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  // Cleared on unmount, so a save still in flight when the user leaves writes nothing and alerts
  // nothing over whatever screen came next.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setState({ kind: 'loading' });
    getPartDepthConsent(partId).then(
      (status) => active && setState({ kind: 'ready', status }),
      () => active && setState({ kind: 'unavailable' }),
    );
    return () => {
      active = false;
    };
  }, [enabled, partId, uid]);

  const change = useCallback(
    async (previous: DepthConsentStatus, next: DepthConsentStatus) => {
      const started = scope;
      const current = () => mounted.current && currentScope.current === started;
      setState({ kind: 'saving' });
      try {
        await setPartDepthConsent(partId, next, uid);
        if (current()) setState({ kind: 'ready', status: next });
      } catch {
        if (!current()) return;
        setState({ kind: 'ready', status: previous });
        Alert.alert(DEPTH_CONSENT_COPY.failureTitle, DEPTH_CONSENT_COPY.failureMessage);
      }
    },
    [partId, scope, uid],
  );

  const control = enabled ? depthConsentControl(state, reviewed) : null;
  if (!control) return null;
  const previous = state.kind === 'ready' ? state.status : null;

  return (
    <View style={[styles.row, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}>
      <Text style={type.headline}>{control.title}</Text>
      <Text style={[type.callout, { color: colors.textSecondary }]}>{control.subtitle}</Text>
      {control.actionLabel && control.nextStatus && previous ? (
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          accessibilityRole="button"
          style={[styles.action, { borderColor: colors.hairline }]}
          onPress={() => void change(previous, control.nextStatus!)}
        >
          <Text style={[type.headline, { color: colors.primary }]}>{control.actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
      <Text style={[type.caption, { color: colors.textMuted }]}>{DEPTH_CONSENT_COPY.stanceNote}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  action: {
    alignSelf: 'flex-start',
    minHeight: HitTarget,
    justifyContent: 'center',
    marginTop: Spacing.xs,
    paddingHorizontal: Spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.pill,
  },
});
