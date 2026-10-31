import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { Radius, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { SettingsCard, SettingsScreen } from '../../src/components/settings/SettingsScreen';
import { InlineError } from '../../src/components/primitives';
import { getAccount } from '../../src/services/accountAuth';
import { useJournalStore } from '../../src/store/journalStore';
import { useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import { LEGAL_NOTICES_BULLET, LEGAL_NOTICES_DISCLOSURE_LINES } from '../../src/services/legalNoticesDisclosure';
import {
  LEGAL_NOTICES_FIELD_LABEL,
  LEGAL_NOTICES_INTRO,
  LEGAL_NOTICES_LOAD_FAILED,
  LEGAL_NOTICES_SAVE,
  LEGAL_NOTICES_SAVE_FAILED,
  LEGAL_NOTICES_TITLE,
  LEGAL_NOTICES_TURN_OFF,
  legalNoticesSavedLine,
} from '../../src/services/legalNoticesCopy';
import { normalizeNoticeEmail } from '../../src/services/noticeEmail';
import type { NoticeContact } from '../../src/supabase/noticeContact';

// Loaded on use through require, as privacy.tsx does, so jest can mock the journal module.
const loadJournal = () => require('../../src/supabase/journal') as typeof import('../../src/supabase/journal');

/**
 * Where legal notices go (GOO-914). The field starts with the address saved, or else the sign-in
 * address, and can be edited; nothing reaches the server until "Save and agree", which records the
 * address with the consent the disclosure above it describes.
 */
export default function LegalNoticesScreen() {
  const { colors, type } = useTheme();
  const [uid, setUid] = useState<string | null>(null);
  const [contact, setContact] = useState<NoticeContact | null>(null);
  const [field, setField] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const generation = useRef(0);
  // Advanced when the session's account changes, so a save or turn-off that started under the old
  // account never shows its answer under the new one (the GOO-556 pattern for mounted screens).
  const accountEpoch = useRef(0);
  const storeUid = useJournalStore((state) => state.uid);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    setLoading(true);
    setLoadFailed(false);
    try {
      const account = await getAccount();
      if (mine !== generation.current) return;
      setUid(account.uid ?? null);
      if (!account.uid) return;
      const { loadNoticeContact, signInEmail } = loadJournal();
      const [saved, signIn] = await Promise.all([loadNoticeContact(account.uid), signInEmail(account.uid)]);
      if (mine !== generation.current) return;
      setContact(saved);
      setField(saved?.email ?? signIn ?? '');
    } catch {
      if (mine === generation.current) setLoadFailed(true);
    } finally {
      if (mine === generation.current) setLoading(false);
    }
  }, []);

  const resetForAccountChange = useCallback(() => {
    accountEpoch.current += 1;
    generation.current += 1;
    setUid(null);
    setContact(null);
    setField('');
    setBusy(false);
    setSaveFailed(false);
    void load();
  }, [load]);
  useResetOnAccountChange(storeUid, resetForAccountChange);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const email = normalizeNoticeEmail(field);
  const unchanged = contact !== null && email === contact.email;
  const canSave = uid !== null && email !== null && !unchanged && !busy && !loading && !loadFailed;

  // The action answers with the state to show; it is applied only if the account is still the one
  // the action started under.
  const run = async (action: (expectedUid: string) => Promise<() => void>) => {
    if (!uid) return;
    const epoch = accountEpoch.current;
    setBusy(true);
    setSaveFailed(false);
    try {
      const apply = await action(uid);
      if (epoch === accountEpoch.current) apply();
    } catch {
      if (epoch === accountEpoch.current) setSaveFailed(true);
    } finally {
      if (epoch === accountEpoch.current) setBusy(false);
    }
  };

  const save = () => run(async (expectedUid) => {
    const saved = await loadJournal().saveNoticeContact(email as string, Date.now(), expectedUid);
    return () => {
      setContact(saved);
      setField(saved.email);
    };
  });

  const turnOff = () => run(async (expectedUid) => {
    await loadJournal().clearNoticeContact(expectedUid);
    return () => setContact(null);
  });

  return (
    <SettingsScreen title={LEGAL_NOTICES_TITLE}>
      <SettingsCard>
        <View style={styles.cardBody}>
          <Text style={[type.body, { color: colors.textSecondary }]}>{LEGAL_NOTICES_INTRO}</Text>
          {loading ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : null}
          {loadFailed ? (
            <InlineError message={LEGAL_NOTICES_LOAD_FAILED} onRetry={() => { void load(); }} style={styles.gap} />
          ) : null}
          {!loading && !loadFailed && uid ? (
            <>
              {contact ? (
                <Text style={[type.body, styles.gap, { color: colors.textPrimary }]}>{legalNoticesSavedLine(contact.email)}</Text>
              ) : null}
              <Text style={[type.caption, styles.gap, { color: colors.textSecondary }]}>{LEGAL_NOTICES_FIELD_LABEL}</Text>
              <TextInput
                value={field}
                onChangeText={setField}
                accessibilityLabel={LEGAL_NOTICES_FIELD_LABEL}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
                maxLength={254}
                editable={!busy}
                style={[type.body, styles.input, { borderColor: colors.hairline, color: colors.textPrimary, backgroundColor: colors.background }]}
              />
              <View style={styles.disclosure}>
                {/* The points' bullet is drawn, not rendered as a glyph (GOO-447). */}
                {LEGAL_NOTICES_DISCLOSURE_LINES.map((line) => line.startsWith(LEGAL_NOTICES_BULLET) ? (
                  <View key={line} style={styles.point}>
                    <View style={[styles.dot, { backgroundColor: colors.textSecondary }]} />
                    <Text style={[type.caption, styles.pointText, { color: colors.textSecondary }]}>{line.slice(LEGAL_NOTICES_BULLET.length)}</Text>
                  </View>
                ) : (
                  <Text key={line} style={[type.caption, { color: colors.textSecondary }]}>{line}</Text>
                ))}
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSave, busy }}
                activeOpacity={ActiveOpacity}
                disabled={!canSave}
                onPress={() => { void save(); }}
                style={[styles.primaryButton, { backgroundColor: colors.primary }, !canSave && styles.disabled]}
              >
                {busy
                  ? <ActivityIndicator accessibilityLabel="Saving" color={colors.textOnPrimary} />
                  : <Text style={[type.headline, { color: colors.textOnPrimary }]}>{LEGAL_NOTICES_SAVE}</Text>}
              </TouchableOpacity>
              {contact ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy }}
                  activeOpacity={ActiveOpacity}
                  disabled={busy}
                  onPress={() => { void turnOff(); }}
                  style={[styles.secondaryButton, { borderColor: colors.hairline }, busy && styles.disabled]}
                >
                  <Text style={[type.body, { color: colors.primary }]}>{LEGAL_NOTICES_TURN_OFF}</Text>
                </TouchableOpacity>
              ) : null}
              {saveFailed ? <InlineError message={LEGAL_NOTICES_SAVE_FAILED} style={styles.gap} /> : null}
            </>
          ) : null}
        </View>
      </SettingsCard>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  cardBody: { padding: Spacing.xl },
  loader: { marginTop: Spacing.lg },
  gap: { marginTop: Spacing.lg },
  input: { marginTop: Spacing.sm, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md },
  disclosure: { marginTop: Spacing.lg, gap: Spacing.sm },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  // Centered on the caption's first line.
  dot: { width: 4, height: 4, borderRadius: 2, marginTop: 7 },
  pointText: { flex: 1 },
  primaryButton: { marginTop: Spacing.lg, paddingVertical: Spacing.lg, borderRadius: Radius.md, alignItems: 'center' },
  secondaryButton: { marginTop: Spacing.md, paddingVertical: Spacing.md, borderWidth: 1, borderRadius: Radius.md, alignItems: 'center' },
  disabled: { opacity: 0.5 },
});
