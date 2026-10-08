import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { groundRecall } from '../../services/groundedRecall';
import { askJournal } from '../../services/recallClient';
import { markAsked, readLastAskedAt, restoreLastAskedAt } from '../../services/recallAskClock';
import { buildEntryTexts, buildRecallCandidates, buildRecallRoster } from '../../services/recallCandidates';
import { type RecallOutcome, holdsCooldown, recallOutcome, recallPreflight } from '../../services/recallOutcome';
import { RECALL_MAX_QUESTION_LENGTH, recallRequestBody } from '../../services/recallRequest';
import { type RecallCitation, type RecallView, recallView, viewAfterPreflight } from '../../services/recallView';
import { useJournalStore } from '../../store/journalStore';
import type { JournalState } from '../../store/journalStoreTypes';
import { captureSession } from '../../store/sessionScope';
import { USE_SUPABASE } from '../../supabase/config';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { CollectionConsentNote } from '../consent/CollectionConsentNote';
import { useCollectionGrant } from '../../hooks/useCollectionGrant';
import { isCollectionGrantRequired } from '../../services/collectionGrant';
import { AskJournalResult } from './AskJournalResult';
import { ASK_JOURNAL_ENABLED } from './askJournalFlag';
import { recallCitations } from './recallCitations';
import { RECALL_COPY } from './recallCopy';

type Phase = { kind: 'idle' } | { kind: 'asking' } | { kind: 'outcome'; view: RecallView };

const IDLE: Phase = { kind: 'idle' };
const ASKING: Phase = { kind: 'asking' };

/**
 * "Ask your journal" (GOO-788, under GOO-650): one question, answered only from the user's own
 * finished entries, with every answer pointing back at what it drew on.
 *
 * The gates run here in order: groundedRecall and recallPreflight decide before any network call
 * (a crisis question, an empty one, the cooldown and thin evidence never leave the device);
 * recall-answer composes from the selected ids; recallOutcome checks what came back. Nothing about
 * a question or an answer is stored, shared, counted or reported (decision 031).
 *
 * Behind ASK_JOURNAL_ENABLED as well as the Supabase flag, so a deep link cannot reach an
 * undeployed function. A session change remounts the screen, so one account's question and
 * answer never outlive it; a reply for a session that is gone is dropped.
 */
export function AskJournalScreen() {
  const router = useRouter();
  const epoch = useJournalStore((s) => s.sessionEpoch);
  // Opened by a link, the screen has nothing under it to go back to.
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/journal');
  };
  if (!USE_SUPABASE || !ASK_JOURNAL_ENABLED) return <AskUnavailable onBack={leave} />;
  return <AskSession key={`ask#${epoch}`} onLeave={leave} />;
}

function AskBack({ onPress }: { onPress: () => void }) {
  const { colors, type } = useTheme();
  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={onPress}
      style={styles.back}
      accessibilityRole="button"
      accessibilityLabel={RECALL_COPY.back}
    >
      <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
      <Text style={[type.subheadline, { color: colors.textSecondary }]}>{RECALL_COPY.back}</Text>
    </TouchableOpacity>
  );
}

function AskUnavailable({ onBack }: { onBack: () => void }) {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, styles.content, { backgroundColor: colors.background, paddingTop: insets.top + Spacing.sm }]}>
      <AskBack onPress={onBack} />
      <Text style={[type.title2, styles.unavailable]}>{RECALL_COPY.unavailable}</Text>
    </View>
  );
}

function citationsFor(outcome: RecallOutcome, state: JournalState): RecallCitation[] {
  if (outcome.kind !== 'answered') return [];
  return recallCitations(outcome.citeIds, { entries: state.entries, parts: state.parts, mentions: state.mentions });
}

function AskSession({ onLeave }: { onLeave: () => void }) {
  const router = useRouter();
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  const [question, setQuestion] = useState('');
  const [phase, setPhase] = useState<Phase>(IDLE);
  // GOO-918: a question is never sent without the collection grant; the inline note offers it.
  const collection = useCollectionGrant();
  // Synchronous, so a second tap before the asking state renders cannot send twice.
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Each outcome is spoken as it arrives. A failure's row is an Android live region already, so
  // there it is spoken on iOS only.
  // A notice under a kept answer is what changed, so that is what is spoken.
  useEffect(() => {
    if (phase.kind !== 'outcome') return;
    if (phase.view.tone === 'failed' && Platform.OS !== 'ios') return;
    AccessibilityInfo.announceForAccessibility(phase.view.notice ?? phase.view.body);
  }, [phase]);

  const show = (outcome: RecallOutcome) => {
    const view = recallView(outcome, citationsFor(outcome, useJournalStore.getState()));
    setPhase({ kind: 'outcome', view });
  };

  // A refusal before any fetch keeps an answer on screen and shows under it (viewAfterPreflight).
  const showPreflight = (outcome: RecallOutcome) => {
    const next = recallView(outcome, []);
    setPhase((current) => ({
      kind: 'outcome',
      view: viewAfterPreflight(current.kind === 'outcome' ? current.view : null, next),
    }));
  };

  const ask = async () => {
    if (busy.current) return;
    busy.current = true;
    Keyboard.dismiss();
    try {
      const state = useJournalStore.getState();
      const now = Date.now();
      const gate = groundRecall({
        question,
        candidates: buildRecallCandidates(state),
        now,
        lastAskedAt: readLastAskedAt(),
      });
      const preflight = recallPreflight({ question, gate });
      if (preflight.kind !== 'fetch') {
        showPreflight(preflight);
        return;
      }
      // Only a question that would leave the device needs the grant (GOO-918). Without it nothing is
      // sent and the question stays, with the inline note beside it.
      if ((await collection.check()) !== 'granted') return;
      // Captured before the send: a reply for a session that is gone is dropped, not shown.
      const scope = captureSession(() => useJournalStore.getState().sessionIdentity());
      const previous = markAsked(now);
      setPhase(ASKING);
      const fetch = await askJournal(recallRequestBody(question, preflight.selection), scope.uid);
      if (!mounted.current) return;
      if (!scope.isCurrent()) {
        setPhase(IDLE);
        return;
      }
      // Refused for the grant (withdrawn since the check): nothing was asked, so no cooldown and no
      // failure; the note (told by the refusal) shows why.
      if (!fetch.ok && isCollectionGrantRequired(fetch.error)) {
        restoreLastAskedAt(now, previous);
        setPhase(IDLE);
        return;
      }
      const outcome = recallOutcome({
        question,
        gate,
        fetch,
        roster: buildRecallRoster(state.parts, state.mentions),
        entryTexts: buildEntryTexts(preflight.selection, state.entries),
      });
      // Unless an answer was composed, nothing was answered, so asking again is not held back.
      if (!holdsCooldown(outcome)) restoreLastAskedAt(now, previous);
      show(outcome);
    } finally {
      busy.current = false;
    }
  };

  const asking = phase.kind === 'asking';
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]} behavior="padding">
      <ScrollView
        style={styles.screen}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm }]}
      >
        <AskBack onPress={onLeave} />
        <Text style={[type.title2, styles.title]} accessibilityRole="header">
          {RECALL_COPY.title}
        </Text>
        <Text style={[type.subheadline, styles.intro, { color: colors.textSecondary }]}>{RECALL_COPY.intro}</Text>
        <CollectionConsentNote gate={collection} style={styles.note} />
        <TextInput
          value={question}
          onChangeText={setQuestion}
          onSubmitEditing={() => void ask()}
          // Multiline so a long question stays readable at large text sizes; the send key still sends.
          multiline
          submitBehavior="submit"
          editable={!asking}
          maxLength={RECALL_MAX_QUESTION_LENGTH}
          returnKeyType="send"
          placeholder={RECALL_COPY.inputPlaceholder}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={RECALL_COPY.inputLabel}
          style={[
            type.body,
            styles.input,
            { color: colors.textPrimary, borderColor: colors.hairline, backgroundColor: colors.surfaceCard },
          ]}
        />
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => void ask()}
          disabled={asking}
          accessibilityRole="button"
          accessibilityState={{ disabled: asking, busy: asking }}
          style={[styles.ask, { backgroundColor: colors.accentDeep }, asking && styles.askBusy]}
        >
          <Text style={[styles.askLabel, { color: colors.textOnPrimary }]}>{RECALL_COPY.askButton}</Text>
        </TouchableOpacity>
        {asking ? (
          <Text style={[type.footnote, styles.asking, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
            {RECALL_COPY.asking}
          </Text>
        ) : null}
        {phase.kind === 'outcome' ? (
          <AskJournalResult
            view={phase.view}
            onRetry={() => void ask()}
            onOpen={(citation) => router.push(citation.href)}
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** About six lines of body text; a longer question scrolls inside the field. */
const INPUT_MAX_HEIGHT = 160;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenHorizontal, paddingBottom: Spacing.xxxl },
  back: {
    minHeight: HitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingRight: Spacing.md,
    alignSelf: 'flex-start',
  },
  title: { marginTop: Spacing.lg },
  intro: { marginTop: Spacing.sm },
  note: { marginTop: Spacing.lg },
  unavailable: { marginTop: Spacing.xxl },
  input: {
    marginTop: Spacing.xl,
    minHeight: HitTarget,
    maxHeight: INPUT_MAX_HEIGHT,
    textAlignVertical: 'top',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
  },
  ask: {
    marginTop: Spacing.md,
    minHeight: HitTarget,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.pill,
  },
  askBusy: { opacity: 0.6 },
  // A bare fontWeight falls back to the system font; pair it with the loaded bold face (GOO-502).
  askLabel: { fontFamily: FontFamilies.sansBold, fontSize: 15, fontWeight: '600' },
  asking: { marginTop: Spacing.lg },
});
