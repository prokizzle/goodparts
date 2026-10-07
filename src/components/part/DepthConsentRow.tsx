import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { USE_SUPABASE } from '../../supabase/config';
import { useJournalStore } from '../../store/journalStore';
import { getPartDepthConsent, setPartDepthConsent } from '../../supabase/journal';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { DepthConsentSheet } from './DepthConsentSheet';
import {
  DEPTH_CONSENT_COPY,
  DEPTH_CONSENT_COPY_REVIEWED,
  DEPTH_CONSENT_SHEET_COPY,
  DEPTH_CONSENT_SHEET_COPY_REVIEWED,
  depthConsentBusy,
  depthConsentControl,
  depthConsentSheetCanGrant,
  depthConsentToggle,
  type DepthConsentState,
  type DepthConsentStatus,
} from '../../data/depthConsent';

interface DepthConsentRowProps {
  partId: string;
  /** Whether the copy has passed GOO-711. Tests pass it; the app uses the flag. */
  reviewed?: boolean;
  /** Whether the sheet's own strings have passed GOO-711. Tests pass it; the app uses the flag. */
  sheetReviewed?: boolean;
}

/** The checkbox's visible square; the whole row around it is the hit target. */
const BOX_SIZE = 22;

/**
 * The per-part "go deeper" control (GOO-745), a checkbox row at the bottom of part detail
 * (GOO-978). It renders nothing, and reads nothing, while DEPTH_CONSENT_COPY_REVIEWED is false
 * (GOO-711). Never pre-checked; checking opens the explanation sheet and grants only on its
 * confirm, every time; unchecking revokes at once. The app's stance note sits under it.
 * While DEPTH_CONSENT_SHEET_COPY_REVIEWED is false it shows only for a granted part, as a revoke,
 * with no (i) and no sheet, so no unreviewed string reaches the screen.
 */
export function DepthConsentRow({
  partId,
  reviewed = DEPTH_CONSENT_COPY_REVIEWED,
  sheetReviewed = DEPTH_CONSENT_SHEET_COPY_REVIEWED,
}: DepthConsentRowProps) {
  const { colors, type } = useTheme();
  const uid = useJournalStore((s) => s.uid);
  const [state, setState] = useState<DepthConsentState>({ kind: 'loading' });
  const enabled = reviewed && USE_SUPABASE;
  // Which part, for which account, this row is showing. A read or a save that finishes after the
  // row moved on (another part, or an account change) must not write its answer into the new one.
  const scope = `${uid ?? ''}:${partId}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  // The sheet is open for one scope only, so moving to another part or account closes it.
  const [sheetScope, setSheetScope] = useState<string | null>(null);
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
      setState({ kind: 'saving', status: next });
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

  const control = enabled ? depthConsentControl(state, reviewed, sheetReviewed) : null;
  if (!control) return null;
  const previous = state.kind === 'ready' ? state.status : null;
  const canGrant = depthConsentSheetCanGrant(state);
  const openSheet = () => setSheetScope(scope);
  const closeSheet = () => setSheetScope(null);

  const toggle = () => {
    if (previous === null) return;
    const action = depthConsentToggle(previous);
    if (action.kind === 'confirm') openSheet();
    else void change(previous, action.next);
  };
  const confirm = () => {
    closeSheet();
    if (previous !== null && canGrant) void change(previous, 'granted');
  };

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={DEPTH_CONSENT_COPY.title}
          accessibilityHint={control.subtitle}
          accessibilityState={{ checked: control.checked, disabled: control.disabled, busy: depthConsentBusy(state) }}
          disabled={control.disabled}
          onPress={toggle}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
        >
          <View
            style={[
              styles.box,
              { borderColor: control.checked ? colors.primary : colors.textMuted },
              control.checked && { backgroundColor: colors.primary },
              control.disabled && styles.boxDisabled,
            ]}
          >
            {control.checked ? <GoodPartsIcon name="check" size={16} color={colors.textOnPrimary} /> : null}
          </View>
          <View style={styles.text}>
            <Text style={type.headline}>{DEPTH_CONSENT_COPY.title}</Text>
            <Text style={[type.footnote, { color: colors.textSecondary }]}>{control.subtitle}</Text>
          </View>
        </Pressable>
        {sheetReviewed ? (
          <TouchableOpacity
            activeOpacity={ActiveOpacity}
            accessibilityRole="button"
            accessibilityLabel={DEPTH_CONSENT_SHEET_COPY.infoLabel}
            onPress={openSheet}
            style={styles.info}
          >
            <GoodPartsIcon name="info" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>
      <Text style={[type.caption, styles.stance, { color: colors.textMuted }]}>{DEPTH_CONSENT_COPY.stanceNote}</Text>
      {sheetReviewed ? (
        <DepthConsentSheet
          visible={sheetScope === scope}
          canGrant={canGrant}
          onConfirm={confirm}
          onDismiss={closeSheet}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: Spacing.xxl, gap: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  // The row's whole width is the hit target, and its height never drops below one, so the place it
  // takes is the same while loading as once read.
  toggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: HitTarget,
    gap: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  pressed: { opacity: ActiveOpacity },
  box: {
    width: BOX_SIZE,
    height: BOX_SIZE,
    borderWidth: 2,
    borderRadius: Radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxDisabled: { opacity: 0.5 },
  text: { flex: 1, gap: 2 },
  info: { width: HitTarget, height: HitTarget, alignItems: 'center', justifyContent: 'center' },
  // Lined up with the title, under the checkbox's square.
  stance: { paddingLeft: BOX_SIZE + Spacing.md },
});
