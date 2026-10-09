import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Spacing } from '../../src/design-tokens/spacing';
import { useJournalStore, type FSPart } from '../../src/store/journalStore';
import { captureSession } from '../../src/store/sessionScope';
import { USE_SUPABASE } from '../../src/supabase/config';
import { createPartVisit, getPartDepthConsent, type CreatePartVisitInput } from '../../src/supabase/journal';
import { useCollectionGrant } from '../../src/hooks/useCollectionGrant';
import { CollectionConsentNote } from '../../src/components/consent/CollectionConsentNote';
import { isCollectionGrantRequired } from '../../src/services/collectionGrant';
import { useKeyedLoad } from '../../src/hooks/useKeyedLoad';
import { accountDataKey, useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import { useAnnounceOnEnter } from '../../src/hooks/useAnnounceOnEnter';
import { partSubject } from '../../src/data/reflectSubject';
import type { UnblendingPrompt } from '../../src/data/unblendingPrompts';
import {
  consentReadFrom,
  consentReadWithChange,
  visitConsentNeeded,
  visitPromptChoice,
  type VisitPromptChoice,
} from '../../src/components/visit/visitPrompt';
import { useDepthConsentChange } from '../../src/components/visit/useDepthConsentChange';
import { EMPTY_VISIT_DRAFT, savedVisitRow, withNote, withStanceTapped } from '../../src/components/visit/visitDraft';
import { visitSaveRefusal, visitSaveShouldReport } from '../../src/components/visit/visitErrors';
import {
  frozenAfterConsentChange,
  shownVisitPrompt,
  visitFooter,
  visitPayloadToSend,
  visitStart,
  type VisitPhase,
} from '../../src/components/visit/visitPhase';
import { notifyVisitSaved } from '../../src/components/visit/visitSaved';
import { initialVisitAccountEpoch, nextVisitAccountEpoch } from '../../src/components/visit/visitAccountEpoch';
import { VISIT_COPY } from '../../src/components/visit/visitCopy';
import { VisitBack, VisitNotice, type VisitNoticeBody } from '../../src/components/visit/VisitNotice';
import { VisitPromptCard } from '../../src/components/visit/VisitPromptCard';
import { VisitInputs } from '../../src/components/visit/VisitInputs';
import { VisitSaveBar } from '../../src/components/visit/VisitSaveBar';
import { VisitSavedPanel } from '../../src/components/visit/VisitSavedPanel';
import { CrisisResourcesCard } from '../../src/components/journal/CrisisResourcesCard';
import { tooBlendedOffer } from '../../src/components/system/tooBlended';
import { TooBlendedButton } from '../../src/components/system/TooBlendedButton';
import { useVisitHandoff } from '../../src/components/visit/useVisitHandoff';

const DRAFT: VisitPhase = { kind: 'draft' };
const SAVING: VisitPhase = { kind: 'saving' };
const ACCOUNT_CHANGED: VisitPhase = { kind: 'failed', refusal: 'account_changed' };
const PART_LOADING: VisitNoticeBody = { kind: 'loading' };

/**
 * A part Visit (GOO-609): one prompt for the part, an optional word for how the user is meeting
 * it and an optional note, saved as a Visit on the part. Written only: nothing here reaches the
 * microphone, and Reflect, offered once the Visit is saved, only opens the record sheet.
 *
 * A uid switch starts the Visit again as a new screen, so nothing of the previous account's can
 * outlive it: the part and its consent are read for the new account, and the draft, the sent
 * payload, the frozen prompt and the client key are all dropped. The key matters most. A claimed
 * account keeps the Visits it took over, so the old key could answer a new note with an earlier
 * Visit's id. Only the store hydrating (a first uid before any account was seen) is not a
 * switch; a sign-out and the sign-in after it both are (see visitAccountEpoch).
 */
export default function VisitRoute() {
  // Opened from a system edge, the route carries its id (GOO-979); never a name.
  const { partId, edgeId } = useLocalSearchParams<{ partId: string; edgeId?: string }>();
  const uid = useJournalStore((s) => s.uid);
  const [account, setAccount] = useState(() => initialVisitAccountEpoch(uid));
  const next = nextVisitAccountEpoch(account, uid);
  if (next !== account) setAccount(next);
  return <VisitScreen key={`${partId}#${next.restarts}`} partId={partId} edgeId={edgeId} />;
}

function VisitScreen({ partId, edgeId }: { partId: string; edgeId?: string }) {
  const router = useRouter();
  const { part, view, retry } = useVisitPart(partId);
  // Opened by a link, the Visit has no screen under it to go back to.
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/part/[id]', params: { id: partId } });
  };

  // The Firebase fallback has no Visit RPCs, and every load above stays off.
  if (!USE_SUPABASE) return <VisitNotice body={{ kind: 'message', message: VISIT_COPY.unavailable }} onBack={leave} />;
  if (part !== null) return <VisitSession part={part} edgeId={edgeId} onLeave={leave} />;
  if (view.status === 'loading') return <VisitNotice body={PART_LOADING} onBack={leave} />;
  if (view.status === 'error') {
    return <VisitNotice body={{ kind: 'error', message: VISIT_COPY.partLoadError, onRetry: retry }} onBack={leave} />;
  }
  return <VisitNotice body={{ kind: 'message', message: VISIT_COPY.partNotFound }} onBack={leave} />;
}

/**
 * The part: the store's copy, or a direct load when the store does not hold it (the parts tab
 * caches only the top parts). Held once seen, so a Visit in progress outlives the part leaving
 * the store: a parts reload can evict it and a merge can take it away, and the save then says the
 * part is gone rather than the note vanishing with it.
 */
function useVisitPart(partId: string) {
  const storePart = useJournalStore((s) => s.parts.find((p) => p.id === partId));
  const loadPart = useJournalStore((s) => s.loadPart);
  const load = useKeyedLoad(partId, loadPart, USE_SUPABASE && !storePart);
  // Rows can move into the account under the same uid (GOO-523). This reloads; it never clears.
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(accountKey, load.retry);
  const live = storePart ?? (load.view.status === 'ready' ? load.view.value : null);
  const [held, setHeld] = useState<FSPart | null>(null);
  if (live !== null && live !== held) setHeld(live);
  return { part: live ?? held, view: load.view, retry: load.retry };
}

/**
 * The question the Visit asks. The part's go-deeper consent is read only when its role's prompt
 * is exile-forward, and the view is read only through consentReadFrom: a load that is not needed
 * never settles. The first ready choice is frozen for the screen's life (shownVisitPrompt), so a
 * consent read again after rows move in never swaps the question under an answer.
 *
 * The go-deeper row writes after that read, and its change wins over it. A revoke takes an exile
 * prompt away until something is sent (frozenAfterConsentChange), and the screen then says Visits
 * are unavailable for the part. `sent` is whether a payload has gone out.
 */
function useVisitPrompt(part: FSPart, sent: boolean): VisitPromptChoice {
  const needed = visitConsentNeeded(part.roleCategory);
  const { view, retry } = useKeyedLoad(part.id, getPartDepthConsent, USE_SUPABASE && needed);
  const { status: changed, clear: clearChange } = useDepthConsentChange(part.id);
  // The read after an account change is newer than any change heard before it.
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(
    accountKey,
    useCallback(() => {
      clearChange();
      retry();
    }, [clearChange, retry]),
  );
  const choice = visitPromptChoice(part.roleCategory, consentReadWithChange(consentReadFrom(needed, view), changed));
  const [frozen, setFrozen] = useState<UnblendingPrompt | null>(null);
  const kept = changed === null ? frozen : frozenAfterConsentChange(frozen, changed, sent);
  if (kept !== frozen) setFrozen(kept);
  else if (frozen === null && choice.kind === 'ready') setFrozen(choice.prompt);
  return shownVisitPrompt(kept, choice);
}

function VisitSession({ part, edgeId, onLeave }: { part: FSPart; edgeId?: string; onLeave: () => void }) {
  const { colors, type } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [sent, setSent] = useState<CreatePartVisitInput | null>(null);
  const choice = useVisitPrompt(part, sent !== null);
  // GOO-918: a Visit's note is never sent without the collection grant; the inline note offers it.
  const collection = useCollectionGrant();
  // Lazy, so the key is minted once for this screen instance and render stays pure (React Compiler).
  const [start] = useState(() => visitStart(part.id, Date.now()));
  const [draft, setDraft] = useState(EMPTY_VISIT_DRAFT);
  const [phase, setPhase] = useState<VisitPhase>(DRAFT);
  const footer = visitFooter(phase, choice.kind === 'ready', sent !== null);
  const handoff = useVisitHandoff(part.id, edgeId, phase.kind === 'saved');
  // The guarded part's Visit replaces this one rather than stacking on it, as the self-finding
  // handoff does: this Visit is saved, and back from the next leads to where the user came from.
  const offer = handoff.offer;
  // Synchronous, so a second tap before the saving state renders cannot send twice.
  const busy = useRef(false);
  // Cleared on unmount: a save that lands after the user left sets no state. Part detail is still
  // told about it (below).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Spoken when the save lands, not on the tap.
  useAnnounceOnEnter(phase.kind === 'saved', VISIT_COPY.savedTitle);
  // Why a save failed, spoken on iOS only: on Android the line's live region reads it, and would
  // read it twice (LockScreenRecording splits it the same way).
  useAnnounceOnEnter(Platform.OS === 'ios' && phase.kind === 'failed', footer.message ?? '');

  // An exile without a grant, reached by a link, or with the grant withdrawn on the go-deeper row
  // before anything was sent.
  if (choice.kind === 'unavailable') {
    return <VisitNotice body={{ kind: 'message', message: VISIT_COPY.unavailableForPart }} onBack={onLeave} />;
  }

  const save = async () => {
    if (busy.current || footer.saveDisabled || choice.kind !== 'ready') return;
    busy.current = true;
    Keyboard.dismiss();
    // Nothing is sent without the collection grant (GOO-918). Asked before anything changes, so a
    // refusal leaves the Visit as it is, with the inline note beside it.
    if ((await collection.check()) !== 'granted') {
      busy.current = false;
      return;
    }
    // Captured before the send: an answer that lands after the session moved belongs to a
    // session that is gone, and must not be shown or passed to part detail.
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    const before = { sent, phase };
    const payload = visitPayloadToSend(sent, phase, {
      partId: part.id,
      promptId: choice.prompt.id,
      clientKey: start.clientKey,
      startedMs: start.startedMs,
      nowMs: Date.now(),
      draft,
    });
    setSent(payload);
    setPhase(SAVING);
    try {
      const id = await createPartVisit(payload, session.uid);
      if (!session.isCurrent()) {
        if (mounted.current) setPhase(ACCOUNT_CHANGED);
        return;
      }
      // Told even when the user left before the answer: the Visit is stored and there is no delete,
      // so a part detail that never showed it could lead them to save it again.
      notifyVisitSaved(savedVisitRow(id, payload));
      if (mounted.current) setPhase({ kind: 'saved', visitId: id });
    } catch (error) {
      // Refused for the grant (withdrawn since the check): nothing was sent, so the Visit goes back
      // to what it was, and the note (told by the refusal) shows why.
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
      if (visitSaveShouldReport(refusal)) Sentry.captureException(error, { tags: { flow: 'visit.save' } });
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
        {handoff.opener ? <Text style={[type.body, styles.opener, { color: colors.textSecondary }]}>{handoff.opener}</Text> : null}
        <VisitPromptCard part={part} choice={choice} />
        {/* Opened from an edge, before the user starts: no word chosen, no note, nothing sent (GOO-979). */}
        <TooBlendedButton
          offer={tooBlendedOffer(handoff.opener !== null, draft.stance !== null || draft.note !== '' || sent !== null)}
        />
        {/* Nothing to answer until the question is on screen. Once saved, the panel replaces
            the answers and Save, and carries Reflect and the way back itself. */}
        {phase.kind === 'saved' ? (
          <VisitSavedPanel
            subject={partSubject(part)}
            note={sent?.note ?? null}
            onBackToPart={onLeave}
            offer={offer ? { label: offer.label, onPress: () => router.replace(offer.route) } : null}
          />
        ) : choice.kind === 'ready' ? (
          <VisitInputs
            draft={draft}
            locked={footer.inputsLocked}
            onStance={(stance) => setDraft((d) => withStanceTapped(d, stance))}
            onNote={(note) => setDraft((d) => withNote(d, note))}
          />
        ) : null}
        {phase.kind !== 'saved' && choice.kind === 'ready' ? (
          <CollectionConsentNote gate={collection} style={styles.note} />
        ) : null}
        {/* Once a note is sent it was written, whether or not the save lands, so a note that
            reads as crisis gets the resources now (GOO-760). The saved panel shows its own. */}
        {phase.kind !== 'saved' && sent ? <CrisisResourcesCard texts={[sent.note]} /> : null}
      </ScrollView>
      {footer.showSave ? (
        <VisitSaveBar footer={footer} bottomInset={insets.bottom} onSave={() => void save()} onBackToPart={onLeave} />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenHorizontal, paddingBottom: Spacing.xxxl },
  note: { marginTop: Spacing.md },
  opener: { marginTop: Spacing.sm },
});
