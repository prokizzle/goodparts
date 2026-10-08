import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { Spacing } from '../src/design-tokens/spacing';
import { useJournalStore } from '../src/store/journalStore';
import { captureSession } from '../src/store/sessionScope';
import { USE_SUPABASE } from '../src/supabase/config';
import { isTrialExhaustedError } from '../src/data/trial';
import { useAnnounceOnEnter } from '../src/hooks/useAnnounceOnEnter';
import { useBlockedStartAnnouncement } from '../src/hooks/useBlockedStartAnnouncement';
import { usePermissions } from '../src/hooks/usePermissions';
import { useRecording } from '../src/components/recording/RecordingProvider';
import { CrisisResourcesCard } from '../src/components/journal/CrisisResourcesCard';
import { initialVisitAccountEpoch, nextVisitAccountEpoch } from '../src/components/visit/visitAccountEpoch';
import { VisitBack, VisitNotice } from '../src/components/visit/VisitNotice';
import { VisitSaveBar } from '../src/components/visit/VisitSaveBar';
import { LETTER_COPY } from '../src/components/letter/letterCopy';
import {
  draftFromParams,
  letterStart,
  withKind,
  withMode,
  withPart,
  withPerson,
  withPersonName,
  withText,
  type LetterDraft,
  type LetterParams,
} from '../src/components/letter/letterDraft';
import {
  draftAddresseeName,
  letterRoster,
  letterVisitPart,
  linkedFromParams,
  rosterAddressee,
} from '../src/components/letter/letterRoster';
import {
  initialLetterStep,
  letterFooter,
  letterPayloadToSend,
  letterRecordLabel,
  letterSaveFailure,
  letterTakeLocks,
  letterTakeMessage,
  letterTakeState,
  stepAfterKind,
  type LetterPayload,
  type LetterSavePhase,
  type LetterStep,
} from '../src/components/letter/letterPhase';
import { letterAddresseeLabel } from '../src/components/letter/letterLabel';
import { LetterAddresseeStep, LetterKindStep } from '../src/components/letter/LetterSteps';
import { LetterComposer } from '../src/components/letter/LetterComposer';
import { LetterRecordBar } from '../src/components/letter/LetterRecordBar';
import { LetterDonePanel } from '../src/components/letter/LetterDonePanel';
import { useLetterLeaveGuard } from '../src/components/letter/useLetterLeaveGuard';
import { useCollectionGrant } from '../src/hooks/useCollectionGrant';
import { CollectionConsentNote } from '../src/components/consent/CollectionConsentNote';
import { isCollectionGrantRequired } from '../src/services/collectionGrant';

const DRAFT: LetterSavePhase = { kind: 'draft' };
const SAVING: LetterSavePhase = { kind: 'saving' };
const SAVED: LetterSavePhase = { kind: 'saved' };

/**
 * An unsent letter (GOO-787): to a part, as a part, to someone in the user's life, or to their past
 * or future self, typed or said out loud, and saved to the journal. It is never sent: nothing here
 * offers a share sheet, an email, a text or a recipient (backend decision 019).
 *
 * Nothing is written before Save, or before a recorded take stops, so leaving at any point saves
 * nothing; leaving with words written asks first, by Back, swipe or the system back. A take already recording stays with the app's
 * recording sheet, whose stop saves it. A uid switch starts the letter again as a new screen, as
 * the Visit does, so the draft, the sent payload and the keys of the previous account never outlive
 * it (visitAccountEpoch).
 */
export default function LetterRoute() {
  const uid = useJournalStore((s) => s.uid);
  const [account, setAccount] = useState(() => initialVisitAccountEpoch(uid));
  const next = nextVisitAccountEpoch(account, uid);
  if (next !== account) setAccount(next);
  return <LetterScreen key={`letter#${next.restarts}`} />;
}

function LetterScreen() {
  const router = useRouter();
  // Opened by a link, the letter has no screen under it to go back to.
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/journal');
  };
  // The Firebase fallback has no letter door: a letter would be saved as a plain take.
  if (!USE_SUPABASE) return <VisitNotice body={{ kind: 'message', message: LETTER_COPY.unavailable }} onBack={leave} />;
  return <LetterSession onLeave={leave} />;
}

function LetterSession({ onLeave }: { onLeave: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<Record<keyof LetterParams, string>>();
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  // Fixed once for this screen instance: the link it opened with, its keys, and its first draft.
  const [linked] = useState(() => linkedFromParams(params));
  const [start] = useState(() => letterStart(Date.now()));
  const roster = useMemo(() => letterRoster(parts, mentions, linked), [parts, mentions, linked]);
  const [draft, setDraft] = useState<LetterDraft>(() => draftFromParams(params));
  const [step, setStep] = useState<LetterStep>(() => initialLetterStep(draftFromParams(params), roster));
  const [phase, setPhase] = useState<LetterSavePhase>(DRAFT);
  const [sent, setSent] = useState<LetterPayload | null>(null);

  const addressee = rosterAddressee(draft, roster);
  const addresseeLabel = draft.kind === null ? '' : letterAddresseeLabel(draft.kind, draftAddresseeName(draft, roster));

  // The recorded letter: the app's one recording flow, keyed to this letter's own prompt key.
  const { recording, takeInFlight, activePromptKey, error, hint, beginRecord, takeOutcomes, handOffRecordTap, showPaywall } =
    useRecording();
  const { allGranted, refresh: refreshPermission } = usePermissions();
  // GOO-918: a typed letter is never sent without the collection grant; the inline note offers it.
  const collection = useCollectionGrant();
  const ownTake = activePromptKey === start.promptKey;
  // A take for this key was seen recording, so its save outcome is on its way. Set while rendering,
  // React's pattern for state that follows an input; a new Record tap clears it.
  const [recorded, setRecorded] = useState(false);
  if (ownTake && recording && !recorded) setRecorded(true);
  const take = letterTakeState({ outcome: takeOutcomes[start.promptKey], inFlight: ownTake && takeInFlight, recorded });
  const noteRecordTap = useBlockedStartAnnouncement({ error, hint, recording, takeInFlight }, handOffRecordTap);

  const footer = letterFooter(phase, sent !== null, draft.text);
  const whoLocked = footer.inputsLocked || letterTakeLocks(take);
  const done = phase.kind === 'saved' || take === 'saved';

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
  // A recorded letter is done once its take is stored, before the server has taken its who, so it
  // announces the recording and not a saved letter.
  const doneRecorded = phase.kind !== 'saved';
  useAnnounceOnEnter(done, doneRecorded ? LETTER_COPY.savedRecordedTitle : LETTER_COPY.savedTitle);
  // Spoken on iOS only: on Android each line's live region reads it (the Visit splits it the same way).
  useAnnounceOnEnter(Platform.OS === 'ios' && phase.kind === 'failed', footer.message ?? '');
  useAnnounceOnEnter(Platform.OS === 'ios' && take === 'failed', LETTER_COPY.failedRecording);

  // Typed words not yet saved are the only thing leaving can lose, by Back, swipe or the system back.
  const back = useLetterLeaveGuard(!done && draft.mode === 'write' && draft.text.trim() !== '', onLeave);

  const save = async () => {
    if (busy.current || footer.saveDisabled || addressee === null) return;
    busy.current = true;
    Keyboard.dismiss();
    // Nothing is sent without the collection grant (GOO-918). Asked before anything changes, so a
    // refusal leaves the letter exactly as written, with the inline note beside it.
    if ((await collection.check()) !== 'granted') {
      busy.current = false;
      return;
    }
    // Captured before the send: an answer that lands after the session moved belongs to a session
    // that is gone.
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    const before = { sent, phase };
    const payload = letterPayloadToSend(sent, phase, { text: draft.text, addressee });
    setSent(payload);
    setPhase(SAVING);
    try {
      // submit_letter_entry, through the journal's own submit; its failures are reported there.
      await useJournalStore.getState().addEntry(payload.text, undefined, null, {
        addressee: payload.addressee,
        clientKey: start.clientKey,
        expectedUid: session.uid,
      });
      if (!mounted.current) return;
      setPhase(session.isCurrent() ? SAVED : { kind: 'failed', ...letterSaveFailure(null, false) });
    } catch (e) {
      // The store refused it for the grant (withdrawn since the check): nothing was sent, so the
      // letter goes back to what it was, and the note (told by the refusal) shows why.
      if (isCollectionGrantRequired(e)) {
        if (mounted.current) {
          setSent(before.sent);
          setPhase(before.phase);
        }
        return;
      }
      const failure = letterSaveFailure(e, session.isCurrent());
      if (failure.refusal === 'gate' && isTrialExhaustedError(e)) showPaywall('trial_gate');
      if (mounted.current) setPhase({ kind: 'failed', ...failure });
    } finally {
      busy.current = false;
    }
  };

  const recordDisabled = !allGranted || takeInFlight || addressee === null || take === 'saved';
  const record = () => {
    if (recordDisabled) return;
    setRecorded(false);
    beginRecord(null, {
      addressee,
      promptText: addresseeLabel,
      promptKey: start.promptKey,
      onStart: () => noteRecordTap('dispatched'),
      onRefused: noteRecordTap,
    });
  };

  const pickKind = (kind: Parameters<typeof withKind>[1]) => {
    const picked = withKind(draft, kind);
    setDraft(picked);
    setStep(stepAfterKind(picked));
  };

  const composing = step === 'compose' && !done;
  // `padding`: under Android edge-to-edge the window no longer resizes for the keyboard (GOO-493).
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]} behavior="padding">
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm }]}
      >
        <VisitBack onPress={back} />
        {done ? (
          <LetterDonePanel
            recorded={doneRecorded}
            text={phase.kind === 'saved' ? (sent?.text ?? null) : null}
            visitPart={letterVisitPart(draft, parts)}
            onBackHome={onLeave}
          />
        ) : step === 'kind' ? (
          <LetterKindStep kind={draft.kind} onPick={pickKind} />
        ) : step === 'addressee' ? (
          <LetterAddresseeStep
            draft={draft}
            roster={roster}
            canContinue={addressee !== null}
            onPart={(id) => setDraft((d) => withPart(d, id))}
            onPerson={(id) => setDraft((d) => withPerson(d, id))}
            onPersonName={(name) => setDraft((d) => withPersonName(d, name))}
            onContinue={() => setStep('compose')}
            onChange={() => setStep('kind')}
          />
        ) : (
          <LetterComposer
            addressee={addresseeLabel}
            draft={draft}
            whoLocked={whoLocked}
            textLocked={footer.inputsLocked}
            hint={footer.hint}
            onMode={(mode) => setDraft((d) => withMode(d, mode))}
            onText={(text) => setDraft((d) => withText(d, text))}
            onChange={() => setStep(draft.kind !== null && stepAfterKind(draft) === 'addressee' ? 'addressee' : 'kind')}
          />
        )}
        {composing && draft.mode === 'write' ? <CollectionConsentNote gate={collection} style={styles.note} /> : null}
        {/* Once a letter is sent it was written, whether or not the save lands (GOO-760). The done
            panel shows its own. */}
        {!done && sent ? <CrisisResourcesCard texts={[sent.text]} /> : null}
      </ScrollView>
      {composing && draft.mode === 'write' ? (
        <VisitSaveBar
          footer={{
            showSave: true,
            saveLabel: footer.saveLabel,
            saveDisabled: footer.saveDisabled || addressee === null,
            busy: footer.busy,
            inputsLocked: footer.inputsLocked,
            message: footer.message,
            showBackToPart: footer.showBackHome,
          }}
          bottomInset={insets.bottom}
          onSave={() => void save()}
          onBackToPart={onLeave}
          backLabel={LETTER_COPY.backHome}
        />
      ) : null}
      {composing && draft.mode === 'record' ? (
        <LetterRecordBar
          label={letterRecordLabel(take)}
          disabled={recordDisabled}
          showGrantRow={!allGranted && !recording}
          message={letterTakeMessage(take)}
          error={error}
          hint={hint}
          bottomInset={insets.bottom}
          onRecord={record}
          onGranted={refreshPermission}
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
