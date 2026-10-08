import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { Spacing } from '../src/design-tokens/spacing';
import { useJournalStore } from '../src/store/journalStore';
import { captureSession } from '../src/store/sessionScope';
import { USE_SUPABASE } from '../src/supabase/config';
import { createSelfFindingVisit, type CreateSelfFindingVisitInput } from '../src/supabase/journal';
import { useCollectionGrant } from '../src/hooks/useCollectionGrant';
import { CollectionConsentNote } from '../src/components/consent/CollectionConsentNote';
import { isCollectionGrantRequired } from '../src/services/collectionGrant';
import { useAnnounceOnEnter } from '../src/hooks/useAnnounceOnEnter';
import { visitSaveRefusal, visitSaveShouldReport } from '../src/components/visit/visitErrors';
import type { VisitPhase } from '../src/components/visit/visitPhase';
import { initialVisitAccountEpoch, nextVisitAccountEpoch } from '../src/components/visit/visitAccountEpoch';
import { VisitBack, VisitNotice } from '../src/components/visit/VisitNotice';
import { VisitSaveBar } from '../src/components/visit/VisitSaveBar';
import { CrisisResourcesCard } from '../src/components/journal/CrisisResourcesCard';
import {
  EMPTY_SELF_FINDING_DRAFT,
  selfFindingPayloadToSend,
  selfFindingPromptAt,
  selfFindingStart,
  withLabelTapped,
  withSelfFindingNote,
} from '../src/components/selfFinding/selfFindingDraft';
import { selfFindingFooter } from '../src/components/selfFinding/selfFindingPhase';
import { SELF_FINDING_COPY } from '../src/components/selfFinding/selfFindingCopy';
import { SelfFindingPromptCard } from '../src/components/selfFinding/SelfFindingPromptCard';
import { SelfFindingPracticeActions } from '../src/components/selfFinding/SelfFindingPracticeActions';
import { SelfFindingRecent } from '../src/components/selfFinding/SelfFindingRecent';
import { SelfFindingClosing } from '../src/components/selfFinding/SelfFindingClosing';
import { SelfFindingSavedPanel } from '../src/components/selfFinding/SelfFindingSavedPanel';

const DRAFT: VisitPhase = { kind: 'draft' };
const SAVING: VisitPhase = { kind: 'saving' };
const ACCOUNT_CHANGED: VisitPhase = { kind: 'failed', refusal: 'account_changed' };

/**
 * A self-finding practice (GOO-706): one question at a time before writing or speaking, then an
 * optional word and note, saved as one create_visit of kind self_finding. Self is not a part
 * (decision 017), so the row names no part and takes no stance. Written only: nothing here reaches
 * the microphone.
 *
 * Nothing is written before Save, so leaving at any point discards the practice. A uid switch
 * starts it again as a new screen, as the part Visit does, so the draft, the sent payload and the
 * client key of the previous account never outlive it. Only the store hydrating (a first uid
 * before any account was seen) is not a switch; a sign-out and the sign-in after it both are
 * (see visitAccountEpoch).
 */
export default function SelfFindingRoute() {
  const uid = useJournalStore((s) => s.uid);
  const [account, setAccount] = useState(() => initialVisitAccountEpoch(uid));
  const next = nextVisitAccountEpoch(account, uid);
  if (next !== account) setAccount(next);
  return <SelfFindingScreen key={`self-finding#${next.restarts}`} />;
}

function SelfFindingScreen() {
  const router = useRouter();
  // Opened by a link, the practice has no screen under it to go back to.
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/journal');
  };
  // The Firebase fallback has no Visit RPCs.
  if (!USE_SUPABASE) return <VisitNotice body={{ kind: 'message', message: SELF_FINDING_COPY.unavailable }} onBack={leave} />;
  return <SelfFindingSession onLeave={leave} />;
}

function SelfFindingSession({ onLeave }: { onLeave: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // Lazy, so the key and the first prompt are fixed once for this screen instance.
  const [start] = useState(() => selfFindingStart(Date.now()));
  const [turns, setTurns] = useState(0);
  const [closing, setClosing] = useState(false);
  const [draft, setDraft] = useState(EMPTY_SELF_FINDING_DRAFT);
  const [phase, setPhase] = useState<VisitPhase>(DRAFT);
  const [sent, setSent] = useState<CreateSelfFindingVisitInput | null>(null);
  // GOO-918: a practice's note is never sent without the collection grant; the inline note offers it.
  const collection = useCollectionGrant();
  // "Another prompt" is gone once the user is closing, so this is the prompt they chose done on.
  const prompt = selfFindingPromptAt(start.offset, turns);
  const footer = selfFindingFooter(phase, sent !== null);
  // Synchronous, so a second tap before the saving state renders cannot send twice.
  const busy = useRef(false);
  // Cleared on unmount: a save that lands after the user left sets no state.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useAnnounceOnEnter(phase.kind === 'saved', SELF_FINDING_COPY.savedTitle);
  // Spoken on iOS only: on Android the line's live region reads it (the Visit splits it the same way).
  useAnnounceOnEnter(Platform.OS === 'ios' && phase.kind === 'failed', footer.message ?? '');

  const save = async () => {
    if (busy.current || footer.saveDisabled) return;
    busy.current = true;
    Keyboard.dismiss();
    // Nothing is sent without the collection grant (GOO-918). Asked before anything changes, so a
    // refusal leaves the practice as it is, with the inline note beside it.
    if ((await collection.check()) !== 'granted') {
      busy.current = false;
      return;
    }
    // Captured before the send: an answer that lands after the session moved belongs to a
    // session that is gone.
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    const before = { sent, phase };
    const payload = selfFindingPayloadToSend(sent, phase, {
      promptId: prompt.id,
      clientKey: start.clientKey,
      startedMs: start.startedMs,
      nowMs: Date.now(),
      draft,
    });
    setSent(payload);
    setPhase(SAVING);
    try {
      const id = await createSelfFindingVisit(payload, session.uid);
      if (!mounted.current) return;
      setPhase(session.isCurrent() ? { kind: 'saved', visitId: id } : ACCOUNT_CHANGED);
    } catch (error) {
      // Refused for the grant (withdrawn since the check): nothing was sent, so the practice goes
      // back to what it was, and the note (told by the refusal) shows why.
      if (isCollectionGrantRequired(error)) {
        if (mounted.current) {
          setSent(before.sent);
          setPhase(before.phase);
        }
        return;
      }
      const refusal = session.isCurrent() ? visitSaveRefusal(error) : 'account_changed';
      // Reported whether or not the user is still here. The error carries the server's code,
      // never the note.
      if (visitSaveShouldReport(refusal)) Sentry.captureException(error, { tags: { flow: 'self_finding.save' } });
      if (mounted.current) setPhase({ kind: 'failed', refusal });
    } finally {
      busy.current = false;
    }
  };

  // `padding`: under Android edge-to-edge the window no longer resizes for the keyboard (GOO-493).
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]} behavior="padding">
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm }]}
      >
        <VisitBack onPress={onLeave} />
        <SelfFindingPromptCard prompt={prompt} showIntro={!closing} />
        {phase.kind === 'saved' ? (
          <SelfFindingSavedPanel note={sent?.note ?? null} onBackHome={onLeave} />
        ) : closing ? (
          <SelfFindingClosing
            draft={draft}
            locked={footer.inputsLocked}
            onLabel={(label) => setDraft((d) => withLabelTapped(d, label))}
            onNote={(note) => setDraft((d) => withSelfFindingNote(d, note))}
          />
        ) : (
          <>
            <SelfFindingPracticeActions onAnother={() => setTurns((n) => n + 1)} onDone={() => setClosing(true)} />
            <SelfFindingRecent />
          </>
        )}
        {closing && phase.kind !== 'saved' ? <CollectionConsentNote gate={collection} style={styles.note} /> : null}
        {/* Once a note is sent it was written, whether or not the save lands (GOO-760). The saved
            panel shows its own. */}
        {phase.kind !== 'saved' && sent ? <CrisisResourcesCard texts={[sent.note]} /> : null}
      </ScrollView>
      {closing && footer.showSave ? (
        <VisitSaveBar
          footer={footer}
          bottomInset={insets.bottom}
          onSave={() => void save()}
          onBackToPart={onLeave}
          backLabel={SELF_FINDING_COPY.backHome}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenHorizontal, paddingBottom: Spacing.xxxl },
  note: { marginTop: Spacing.md },
});
