import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { InlineError, SectionHead, SkeletonCards, SurfaceCard } from '../../src/components/primitives';
import { MicrophoneAccess } from '../../src/components/permissions/MicrophoneAccess';
import { useRecording } from '../../src/components/recording/RecordingProvider';
import { RecordHeroFooter } from '../../src/components/journal/recordHero/RecordHeroFooter';
import { PromptListenButton } from '../../src/components/journal/PromptListenButton';
import { stopInsightSpeech } from '../../src/services/insightSpeech';
import { answersOnce, findPromptOption } from '../../src/components/journal/homePromptOptions';
import {
  promptContextLevel,
  QUOTE_SOURCE_LINK,
  QUOTE_SOURCE_LINK_LABEL,
  promptProvenanceLabel,
  resolveSubjectInfo,
  type PromptContextLevel,
} from '../../src/components/journal/promptCardModel';
import { detailQuotes, entryExcerpt } from '../../src/components/journal/promptDetailModel';
import { recordPillFill } from '../../src/components/journal/promptCards/PromptCard.styles';
import type { PromptOption } from '../../src/components/journal/promptGenerator';
import { widgetPromptLaunch } from '../../src/components/journal/widgetPromptLaunch';
import { partRoleLabel } from '../../src/components/partRoleGlyph';
import { mentionSubtypeLabel } from '../../src/components/mention/mentionLabel';
import { useHomePromptOptions } from '../../src/hooks/useHomePromptOptions';
import { useKeyedLoad, type KeyedLoadView } from '../../src/hooks/useKeyedLoad';
import { useBlockedStartAnnouncement } from '../../src/hooks/useBlockedStartAnnouncement';
import { useAnnounceOnEnter } from '../../src/hooks/useAnnounceOnEnter';
import type { TakeOutcomes } from '../../src/components/recording/takeOutcomes';
import { accountDataKey, useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import { usePermissions } from '../../src/hooks/usePermissions';
import { isReadPromptsAloudEnabled, subscribeReadPromptsAloud } from '../../src/services/readPromptsAloudMode';
import { useJournalStore } from '../../src/store/journalStore';
import { useTheme } from '../../src/theme/ThemeContext';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { FontFamilies, Typography } from '../../src/design-tokens/typography';

/** How many appearances to load for the quotes (passed to the store's loaders as the limit). */
const DETAIL_APPEARANCE_LIMIT = 20;
const RECORD_BUTTON_HEIGHT = 52;

const ANSWERED_TITLE = 'This prompt has been answered';
const CLOSED_TITLE = 'This question isn’t open anymore';
const QUOTES_TITLE = "What you've said before";
const MENTION_NOTES_TITLE = 'Where they came up';
const QUOTES_ERROR = 'Couldn’t load what you’ve said before.';
const MENTION_NOTES_ERROR = 'Couldn’t load where this mention came up.';
const NONE_LINE = "Say whatever comes. There's no wrong answer.";

/** One appearance's text: a part's quote, or a mention's note on how it came up. */
type QuoteSource = { quote: string | null; createdAt: string | null };
type QuoteLoad = { view: KeyedLoadView<QuoteSource[]>; retry: () => void };
type Styles = ReturnType<typeof makeStyles>;

/** The option this screen has settled on for a key; `option: null` means it shows none. */
type Resolution = { key: string; option: PromptOption | null };
type PromptView = { kind: 'closed' } | { kind: 'answered' } | { kind: 'open'; option: PromptOption };
const CLOSED_VIEW: PromptView = { kind: 'closed' };
const ANSWERED_VIEW: PromptView = { kind: 'answered' };

/** The view, and what this screen's Record calls before it asks for a take (see usePromptView). */
interface PromptViewState {
  view: PromptView;
  promptDataReady: boolean;
  /** Withdraw an earlier take's proof for the key, whatever the tap comes to. */
  retake: () => void;
  /**
   * This key's answer is proven and its save confirmed. Unlike the answered view, it does not
   * blink off while a later take (for any prompt) is in flight, so it marks the moment of the
   * answer once, and a screen reader hears it once (GOO-731).
   */
  answerSaved: boolean;
}

/** What the screen reads of the take in flight (useRecording). */
interface TakeState {
  recording: boolean;
  /** A start is dispatched or a take is recording, for any prompt or none. */
  takeInFlight: boolean;
  /** The card key of the prompt the take in flight answers, whichever screen started it. */
  activePromptKey: string | null;
  /** Per card key, whether the last take stopped for it was saved (RecordingContextValue). */
  takeOutcomes: TakeOutcomes;
}

/**
 * What the screen shows for `key`.
 *
 * The options are the one app-wide instance home reads (HomePromptOptionsProvider), so the key
 * resolves here to the option its card showed when it was tapped: before the onboarding-seed
 * read settles, while the first load is in flight, and across local midnight alike. Nothing
 * waits on either.
 *
 * Every option, local or server, is frozen at its first resolve for the current key, so the
 * headline and Record keep the question the user tapped. The day's pick is keyed by its slot
 * (`daily`, or the part or person it names), not its text, and the pick moves when the pool
 * changes or the day turns. The first-session lead about the entry is keyed by that entry, and it
 * leaves the options once a second entry lands. A server prompt's id can vanish without an
 * answer: after every enriched entry the worker's suggest-prompts replaces the whole open set
 * with new ids. The state is set while rendering, React's pattern for adjusting state when an
 * input changes.
 *
 * The frozen option belongs to the key it was resolved for. Expo Router can give this screen
 * instance a new `key` without remounting it (`router.setParams`, or a navigate that updates the
 * params in place), so when the key changes the old key's option is dropped, and the new key is
 * resolved as it stands. Ignoring a stale option, the way `app/entry/[id].tsx` ignores its
 * per-entry flags while the id differs, is not enough here: the option would come back with its
 * key and show what the key resolved to on an earlier visit, possibly an earlier day's pick.
 *
 * A take for this key is this screen's take, whichever screen started it (the provider names the
 * prompt the take in flight answers). "Answered" is claimed only when it is known:
 * - One take answers the frozen option for good (answersOnce: a server prompt, the
 *   first-session lead about the entry, or the day's pick about a part or person, which home
 *   retires for the rest of the day). Home keeps offering the subjectless daily prompt, so it is
 *   never answered here.
 * - A take for this key really recorded. A tap is not enough: a blocked start names no prompt,
 *   and a failed or cancelled native start never records. A new start for this key withdraws
 *   an earlier take's proof until it records itself, so a retry that never records leaves
 *   Record.
 * - No take is in flight. While this key's own take records, its proof is already set and its
 *   save outcome is not known yet; Record stays disabled meanwhile, as it does for any take.
 * - This key's last stopped take did not fail to save. recording.ts reports each take's outcome
 *   under the key it was started with, and the provider forgets a key's outcome only when a new
 *   start for it is dispatched (takeOutcomes). The outcome lands after the stop, so the claim is
 *   never latched: until it lands the screen reads answered, and a failed save takes it back to
 *   the question with Record, and with the save's error under it when the take still held the
 *   live session (a take a newer start superseded reports no error). That Record withdraws the
 *   proof (`retake`), whatever
 *   the tap comes to, so a retry the paywall refuses still leaves the
 *   question with Record. The outcome is this take's own, not the flow's app-wide error: an
 *   attempt elsewhere (another prompt, none, a reflection) cannot vouch for this key's failed
 *   save by clearing that error, and a model refusal or a consent write elsewhere cannot undo a
 *   saved answer by raising one (GOO-731).
 * It does not wait for the prompt to leave the options. The provider's retirement is only a
 * local filter, and every prompts reload (realtime, a resubscribe, loadAll) brings the prompt
 * back until the take's submit marks it answered; a reload in that window must not offer a
 * second answer.
 *
 * So a take that fails in the background, after a clean stop, leaves "answered" standing while
 * this screen is mounted. A transcription or submit failure there sets no flow error: it fails
 * the take's pending card, whose Retry on home submits the kept take with this prompt's id (a
 * failed transcription is a retry, not a re-record), so Record is not offered here. If that
 * take is discarded instead, the server keeps the prompt open and home offers it again after a
 * reload, while this screen still says it was answered until it closes.
 *
 * Every other settled key with no option (an unknown or stale key, or a local pick that moved
 * before its first resolve) is only closed, with copy that claims no answer.
 *
 * When the account changes under the screen, the frozen option and the recorded key are
 * dropped and the key is closed, not resolved again. The old account's option would send its
 * part or mention id, which the new account's submit rejects, and the new account tapped no
 * card. A first uid after none (the store hydrating) is not a switch.
 */
function usePromptView(key: string, take: TakeState, deferResolutionUntilReady = false): PromptViewState {
  const { options, ready } = useHomePromptOptions();
  const uid = useJournalStore((s) => s.uid);
  const live = findPromptOption(options, key);
  const [pinned, setPinned] = useState<Resolution | null>(null);
  // The key a take was seen recording for, from any screen. Kept after the take stops, which is
  // when the answer is claimed, and dropped when a new start for the key has not recorded yet.
  const [recordedFor, setRecordedFor] = useState<string | null>(null);
  const [accountUid, setAccountUid] = useState(uid);
  const held = pinned?.key === key ? pinned : null;
  if (uid !== accountUid) {
    setAccountUid(uid);
    if (accountUid !== null) {
      setPinned({ key, option: null });
      setRecordedFor(null);
    }
  } else {
    if (held === null && (!deferResolutionUntilReady || ready)) {
      const next = live !== null ? { key, option: live } : null;
      if (next !== null || pinned !== null) setPinned(next);
    }
    if (take.activePromptKey === key) {
      const proven = take.recording ? key : null;
      if (recordedFor !== proven) setRecordedFor(proven);
    }
  }
  const retake = useCallback(() => setRecordedFor(null), []);
  const option = held ? held.option : live;
  if (option === null) return { view: CLOSED_VIEW, retake, answerSaved: false, promptDataReady: ready };
  const answered = answersOnce(option) && recordedFor === key && !take.takeInFlight && take.takeOutcomes[key] !== 'failed';
  const answerSaved = answersOnce(option) && recordedFor === key && take.takeOutcomes[key] === 'saved';
  return { view: answered ? ANSWERED_VIEW : { kind: 'open', option }, retake, answerSaved, promptDataReady: ready };
}

/**
 * One prompt from the home tab, opened from its card: the question, where it comes from, as
 * much context as the question itself reveals, and a Record button.
 */
export default function PromptDetail() {
  const { key, record, from } = useLocalSearchParams<{ key: string; record?: string; from?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  const { allGranted, refresh: refreshPermission } = usePermissions();
  const { recording, takeInFlight, activePromptKey, error, hint, beginRecord, takeOutcomes, handOffRecordTap } = useRecording();
  const { view, promptDataReady, retake, answerSaved } = usePromptView(
    key,
    { recording, takeInFlight, activePromptKey, takeOutcomes },
    // A widget launch, recording or not (GOO-1118), names the question the widget showed, so the
    // key resolves only once the prompt data the widget was published from has loaded.
    record === '1' || from === 'widget',
  );
  // Speaks a blocked start's status, which is otherwise only drawn under Record (GOO-726). Back
  // while the start is still opening the mic hands its answer to the provider (GOO-732).
  const noteRecordTap = useBlockedStartAnnouncement({ error, hint, recording, takeInFlight }, handOffRecordTap);
  // Spoken when the save that proves the answer lands, not at the stop, which precedes it: a
  // save that then fails would otherwise be announced as answered first (GOO-731).
  useAnnounceOnEnter(answerSaved, ANSWERED_TITLE);
  // Opt-in (GOO-739): read the question aloud, then record. Off unless turned on in Settings.
  const readAloud = useSyncExternalStore(subscribeReadPromptsAloud, isReadPromptsAloudEnabled, isReadPromptsAloudEnabled);
  const handledWidgetLaunch = useRef(false);
  useEffect(() => {
    if (record !== '1') {
      handledWidgetLaunch.current = false;
      return;
    }
    const launch = widgetPromptLaunch({
      requested: record === '1',
      handled: handledWidgetLaunch.current,
      promptDataReady,
      promptAvailable: view.kind === 'open',
      permissionGranted: allGranted === true,
      recording,
      takeInFlight,
    });
    if (launch === 'ignore' || launch === 'wait') return;
    handledWidgetLaunch.current = true;
    router.setParams({ record: undefined });
    if (launch === 'consume' || view.kind !== 'open') return;
    void stopInsightSpeech(`prompt:${key}`).catch(() => {});
    retake();
    const onStart = () => noteRecordTap('dispatched');
    beginRecord(view.option.id, {
      promptText: view.option.text,
      subject: view.option.subject,
      promptKey: key,
      onStart,
      onRefused: noteRecordTap,
    });
  }, [allGranted, beginRecord, key, noteRecordTap, promptDataReady, record, recording, retake, router, takeInFlight, view]);

  // Opened by onboarding's replace, or by a widget or link on a cold start, the screen has
  // nothing under it, and router.back() would do nothing (GOO-1113).
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/journal');
  };
  const back = (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={leave}
      style={styles.backButton}
      accessibilityRole="button"
      accessibilityLabel="Back"
    >
      <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
      <Text style={styles.backText}>Back</Text>
    </TouchableOpacity>
  );

  if (view.kind !== 'open') {
    return (
      <View style={[styles.missing, { paddingTop: insets.top + Spacing.sm }]}>
        {back}
        <Text style={[type.title2, styles.missingTitle]}>
          {view.kind === 'answered' ? ANSWERED_TITLE : CLOSED_TITLE}
        </Text>
        <Text style={[type.subheadline, styles.missingBody]}>
          The questions still waiting for you are on the home tab.
        </Text>
        {/* An auto-stop that saved says why the take ended. A failed save reports after the
            stop and takes the screen back to the question, where Record answers it again. */}
        {view.kind === 'answered' ? <RecordHeroFooter hint={hint} /> : null}
      </View>
    );
  }

  const { option } = view;
  const info = resolveSubjectInfo(option, parts, mentions);
  // Home never stops a take from a prompt, and neither does this screen: beginRecord is a stop
  // toggle during one, and RecordingSheet owns stop.
  const recordDisabled = !allGranted || takeInFlight;
  const showGrantRow = !allGranted && !recording;
  const onRecord = () => {
    if (recordDisabled) return;
    retake();
    // How the tap went, so only a status it raised is spoken: onStart when the take is dispatched,
    // onRefused with the gate that refused it.
    const onStart = () => noteRecordTap('dispatched');
    beginRecord(option.id, { promptText: option.text, subject: option.subject, promptKey: key, onStart, onRefused: noteRecordTap });
  };

  // Record ends this prompt's reading itself: a start a gate refuses (paywall, consent, model)
  // never reaches the recorder's own stop, and the reading would then end by asking again.
  const onRecordTap = () => {
    void stopInsightSpeech(`prompt:${key}`).catch(() => {});
    onRecord();
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingTop: insets.top + Spacing.sm, paddingBottom: Spacing.xxxl }}
      >
        <View style={styles.header}>{back}</View>
        <View style={styles.body}>
          {/* The question leads and the provenance line sits under it, as on the home card. */}
          <Text style={[type.title, styles.headline]} accessibilityRole="header">
            {option.text}
          </Text>
          <Text style={[type.microWide, styles.provenance]}>{promptProvenanceLabel(option, info)}</Text>
          <PromptContext option={option} level={promptContextLevel(option, info)} styles={styles} />
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md }]}>
        {/* The grant row explains why Record is disabled. The flow's error and hint go directly
            under Record: a start can fail without opening the RecordingSheet, and its status is
            then the only feedback (gap-0). Home's copy of it sits behind this screen. */}
        {showGrantRow ? <MicrophoneAccess onGranted={refreshPermission} /> : null}
        {readAloud ? (
          <PromptListenButton speechId={`prompt:${key}`} text={option.text} disabled={recordDisabled} onFinished={onRecord} />
        ) : null}
        <TouchableOpacity
          onPress={onRecordTap}
          disabled={recordDisabled}
          accessibilityState={{ disabled: recordDisabled }}
          accessibilityRole="button"
          accessibilityLabel="Record"
          accessibilityHint="Records your answer to this question"
          activeOpacity={ActiveOpacity}
          style={[styles.recordButton, recordDisabled && styles.recordButtonDisabled]}
        >
          <GoodPartsIcon name="micFill" size={17} color={recordDisabled ? colors.textMuted : colors.accentText} />
          <Text style={[styles.recordLabel, recordDisabled && styles.recordLabelDisabled]}>Record</Text>
        </TouchableOpacity>
        {showGrantRow ? null : <RecordHeroFooter error={error} hint={hint} />}
      </View>
    </View>
  );
}

/**
 * As much context as the prompt text already reveals (promptContextLevel). A prompt that does
 * not name its part or person shows only the user's own words: server prompts avoid the name
 * on purpose, so the answer is not steered by what the system believes about it.
 */
function PromptContext({ option, level, styles }: { option: PromptOption; level: PromptContextLevel; styles: Styles }) {
  if (option.quoteBack) return <QuoteBackContext quote={option.quoteBack} styles={styles} />;
  const subject = option.subject;
  if (level === 'none' || subject === null) return <NoneLine styles={styles} />;
  if (subject.kind === 'entry') return <EntryContext entryId={subject.id} styles={styles} />;
  if (subject.kind === 'part') return <PartContext partId={subject.id} profile={level === 'profile'} styles={styles} />;
  if (subject.kind === 'mention' && level === 'profile') return <MentionContext mentionId={subject.id} styles={styles} />;
  // A mention's appearances hold the model's note on how it came up (detect-persons `context`),
  // not the user's words, and the note can name the person and read into them. A question that
  // does not name the person therefore has nothing of the user's own to show.
  return <NoneLine styles={styles} />;
}

function QuoteBackContext({ quote, styles }: { quote: NonNullable<PromptOption['quoteBack']>; styles: Styles }) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View style={styles.quoteBack}>
      <Text style={styles.quote}>“{quote.quotedSnippet}”</Text>
      <TouchableOpacity
        onPress={() => router.push({ pathname: '/entry/[id]', params: { id: quote.sourceEntryId } })}
        accessibilityRole="link"
        accessibilityLabel={QUOTE_SOURCE_LINK_LABEL}
        activeOpacity={ActiveOpacity}
        style={styles.sourceLink}
      >
        <Text style={[styles.linkText, { color: colors.accentText }]}>{QUOTE_SOURCE_LINK}</Text>
      </TouchableOpacity>
    </View>
  );
}

function NoneLine({ styles }: { styles: Styles }) {
  const { type } = useTheme();
  return <Text style={[type.body, styles.noneLine]}>{NONE_LINE}</Text>;
}

/**
 * A subject's appearances, keyed by its id. Reloaded when the account's data may have changed
 * under the same screen: a merge claim that lands later under the same uid (GOO-523), as the
 * part screen does. A switch to another account closes this screen instead (usePromptView).
 */
function useAppearanceLoad(subjectId: string, load: (id: string) => Promise<QuoteSource[]>): QuoteLoad {
  const appearances = useKeyedLoad(subjectId, load);
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(accountKey, appearances.retry);
  return appearances;
}

function PartContext({ partId, profile, styles }: { partId: string; profile: boolean; styles: Styles }) {
  const router = useRouter();
  const part = useJournalStore((s) => s.parts.find((p) => p.id === partId));
  const loadPartAppearances = useJournalStore((s) => s.loadPartAppearances);
  const load = useCallback(
    (id: string): Promise<QuoteSource[]> => loadPartAppearances(id, DETAIL_APPEARANCE_LIMIT),
    [loadPartAppearances],
  );
  const quotes = useAppearanceLoad(partId, load);
  if (!profile || !part) {
    // Nothing quotable yet: the encouragement line, so the question does not stand alone.
    return <AppearanceSection load={quotes} title={QUOTES_TITLE} errorMessage={QUOTES_ERROR} quoted noneWhenEmpty styles={styles} />;
  }
  // `||`, not `??`, so an empty-string summary falls through to the description, as on the
  // part screen.
  return (
    <ProfileContext
      name={part.name}
      label={partRoleLabel(part.roleCategory)}
      about={part.summary || part.description}
      linkLabel="See this part"
      onOpen={() => router.push({ pathname: '/part/[id]', params: { id: partId } })}
      styles={styles}
    >
      <AppearanceSection
        load={quotes}
        title={QUOTES_TITLE}
        errorMessage={QUOTES_ERROR}
        quoted
        noneWhenEmpty={false}
        styles={styles}
      />
    </ProfileContext>
  );
}

/** Only for a prompt that names the person (see PromptContext). */
function MentionContext({ mentionId, styles }: { mentionId: string; styles: Styles }) {
  const router = useRouter();
  const mention = useJournalStore((s) => s.mentions.find((m) => m.id === mentionId));
  const loadMentionAppearances = useJournalStore((s) => s.loadMentionAppearances);
  // `context` is the model's short description of how the mention came up in an entry, not a
  // sentence the user said, so it is shown as a note under its own heading, never as a quote.
  const load = useCallback(
    async (id: string): Promise<QuoteSource[]> =>
      (await loadMentionAppearances(id, DETAIL_APPEARANCE_LIMIT)).map((a) => ({ quote: a.context, createdAt: a.createdAt })),
    [loadMentionAppearances],
  );
  const notes = useAppearanceLoad(mentionId, load);
  if (!mention) return <NoneLine styles={styles} />;
  return (
    <ProfileContext
      name={mention.name}
      label={mentionSubtypeLabel(mention)}
      about={mention.summary}
      linkLabel="See this mention"
      onOpen={() => router.push({ pathname: '/mention/[id]', params: { id: mentionId } })}
      styles={styles}
    >
      <AppearanceSection
        load={notes}
        title={MENTION_NOTES_TITLE}
        errorMessage={MENTION_NOTES_ERROR}
        quoted={false}
        noneWhenEmpty={false}
        styles={styles}
      />
    </ProfileContext>
  );
}

/** The first-session prompt is about the entry itself: its title and the start of what was said. */
function EntryContext({ entryId, styles }: { entryId: string; styles: Styles }) {
  const { type } = useTheme();
  const entry = useJournalStore((s) => s.entries.find((e) => e.id === entryId));
  const excerpt = entryExcerpt(entry?.transcript);
  // The option is frozen, so the entry can leave the store while the question stays.
  if (!entry || (!entry.title && !excerpt)) return <NoneLine styles={styles} />;
  return (
    <ContextSection title={QUOTES_TITLE} styles={styles}>
      <SurfaceCard elevated={false} style={styles.card}>
        {entry.title ? <Text style={[type.headline, styles.entryTitle]}>{entry.title}</Text> : null}
        {excerpt ? <Text style={styles.quote}>{excerpt}</Text> : null}
      </SurfaceCard>
    </ContextSection>
  );
}

interface ProfileContextProps {
  name: string;
  /** The part's role, or the person's relationship. */
  label: string;
  about: string | undefined;
  /** The appearances section, between the profile card and the link. */
  children: ReactNode;
  linkLabel: string;
  onOpen: () => void;
  styles: Styles;
}

/** Shown only when the prompt text already names its part or person, so it reveals nothing
 *  the question has not. */
function ProfileContext({ name, label, about, children, linkLabel, onOpen, styles }: ProfileContextProps) {
  const { colors, type } = useTheme();
  return (
    <>
      <SurfaceCard style={[styles.card, styles.profile]}>
        <Text style={type.title3}>{name}</Text>
        <Text style={[type.captionLabel, styles.profileLabel]}>{label}</Text>
        {about ? <Text style={[type.body, styles.profileAbout]}>{about}</Text> : null}
      </SurfaceCard>
      {children}
      <TouchableOpacity
        activeOpacity={ActiveOpacity}
        onPress={onOpen}
        accessibilityRole="link"
        style={styles.link}
      >
        <Text style={[styles.linkText, { color: colors.accentText }]}>{linkLabel}</Text>
        <GoodPartsIcon name="chevronRight" size={14} color={colors.accentText} />
      </TouchableOpacity>
    </>
  );
}

interface AppearanceSectionProps {
  load: QuoteLoad;
  title: string;
  errorMessage: string;
  /** True for the user's own words (a part's quotes), shown in quotation marks. False for a
   *  mention's notes, which the model wrote. */
  quoted: boolean;
  /** When nothing is left to show: the encouragement line, or nothing at all. */
  noneWhenEmpty: boolean;
  styles: Styles;
}

/** The newest appearances of the subject. A failed load offers Retry, never an empty answer. */
function AppearanceSection({ load, title, errorMessage, quoted, noneWhenEmpty, styles }: AppearanceSectionProps) {
  const { view, retry } = load;
  if (view.status === 'loading') {
    return (
      <ContextSection title={title} styles={styles}>
        <SkeletonCards count={2} lines={2} />
      </ContextSection>
    );
  }
  if (view.status === 'error') {
    return (
      <ContextSection title={title} styles={styles}>
        <InlineError message={errorMessage} onRetry={retry} />
      </ContextSection>
    );
  }
  const texts = detailQuotes(view.value);
  if (texts.length === 0) return noneWhenEmpty ? <NoneLine styles={styles} /> : null;
  return (
    <ContextSection title={title} styles={styles}>
      {texts.map((text, i) => (
        <SurfaceCard key={`${i}-${text}`} elevated={false} style={styles.card}>
          <Text style={quoted ? styles.quote : styles.note}>{quoted ? `“${text}”` : text}</Text>
        </SurfaceCard>
      ))}
    </ContextSection>
  );
}

function ContextSection({ title, children, styles }: { title: string; children: ReactNode; styles: Styles }) {
  return (
    <View>
      <SectionHead title={title} style={styles.sectionHead} />
      <View style={styles.list}>{children}</View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    scroll: { flex: 1 },
    missing: { flex: 1, backgroundColor: colors.background, paddingHorizontal: Spacing.screenHorizontal },
    missingTitle: { marginTop: Spacing.xxl, color: colors.textPrimary },
    missingBody: { marginTop: Spacing.sm, color: colors.textSecondary },
    header: { paddingHorizontal: Spacing.screenHorizontal },
    backButton: {
      minHeight: HitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      justifyContent: 'center',
      paddingRight: Spacing.md,
      alignSelf: 'flex-start',
    },
    backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
    body: { paddingHorizontal: Spacing.screenHorizontal, paddingTop: Spacing.md },
    headline: { color: colors.textPrimary },
    provenance: { marginTop: Spacing.md, color: colors.textSecondary },
    noneLine: { marginTop: Spacing.xxl, color: colors.textSecondary },
    sectionHead: { paddingHorizontal: 0, paddingTop: Spacing.xxl, paddingBottom: Spacing.sm },
    list: { gap: Spacing.sm },
    card: { padding: Spacing.cardPadding, borderRadius: Radius.lg },
    profile: { marginTop: Spacing.xxl, gap: Spacing.xs },
    profileLabel: { color: colors.textMuted },
    profileAbout: { marginTop: Spacing.sm, color: colors.textSecondary },
    entryTitle: { color: colors.textPrimary, marginBottom: Spacing.xs },
    // No heading of its own: the provenance line above already says where the quote came from
    // (GOO-988), so the block keeps the gap a section head would have given it.
    quoteBack: { marginTop: Spacing.xxl },
    quote: {
      fontFamily: Typography.body.fontFamily,
      fontSize: 15,
      lineHeight: 22,
      fontStyle: 'italic',
      color: colors.textSecondary,
    },
    // Upright, unlike a quote: the text is the model's, not the user's.
    note: { fontFamily: Typography.body.fontFamily, fontSize: 15, lineHeight: 22, color: colors.textSecondary },
    link: {
      minHeight: HitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      alignSelf: 'flex-start',
      marginTop: Spacing.lg,
    },
    sourceLink: {
      minHeight: HitTarget,
      justifyContent: 'center',
      alignSelf: 'flex-start',
      marginTop: Spacing.sm,
    },
    // A bare fontWeight falls back to the system font; pair it with the loaded bold face
    // (GOO-502).
    linkText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600' },
    // Fixed under the scroll area, so Record stays one tap away however long the context runs.
    footer: {
      paddingHorizontal: Spacing.screenHorizontal,
      paddingTop: Spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.hairline,
      backgroundColor: colors.background,
    },
    // The home card's tinted pill at full width: white on accentDeep is under AA for a text
    // label in light mode (GOO-437).
    recordButton: {
      height: RECORD_BUTTON_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderRadius: Radius.pill,
      backgroundColor: recordPillFill(colors.accent),
    },
    recordButtonDisabled: { backgroundColor: colors.hairline },
    recordLabel: { fontFamily: FontFamilies.sansBold, fontSize: 16, fontWeight: '600', color: colors.accentText },
    recordLabelDisabled: { color: colors.textMuted },
  });
