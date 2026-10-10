
/**
 * What can be copied from a content screen, and how it reads once it leaves the app
 * (GOO-366).
 *
 * The whole feature is "give people their own words back and let them decide" — so this
 * deliberately produces no report, names no purpose, and describes no use. Menu labels
 * name the CONTENT ("Transcript"), never a recipient or an intent. GOO-132 was closed
 * partly because "Share with your therapist" invites App Store Guideline 1.4.1 treatment
 * as a medical app, and it would contradict the pipeline's own posture — analyze.ts is
 * instructed "Do not diagnose", and the eval rubric scores for "an attuned guide, not a
 * clinician".
 *
 * Pure, so the composition is testable without a share sheet; the menu and the platform
 * calls live in the component.
 */

import { plainEntryRefs } from '../components/journal/insightRefs';

/**
 * Who produced a field.
 *
 * Carried because it changes as soon as content leaves the app. A transcript is the
 * user's own words; a summary, a mood, a theme and a detected part are a model's reading
 * of them. Someone pasting a summary into a message can easily forget that, and the
 * difference matters most exactly when it is hardest to see — in someone else's inbox.
 */
export type ContentSource = 'you' | 'goodparts';

export interface CopyableField {
  /** Stable key for tests and menu keys; never shown. */
  id: string;
  /** Menu label. Names the content, never a use. */
  label: string;
  value: string;
  source: ContentSource;
}

/**
 * Drop fields with nothing in them.
 *
 * A menu offering "Summary" that copies an empty string is worse than one that omits it:
 * the user taps, nothing lands on the clipboard, and there is no feedback explaining why.
 * Whitespace-only counts as empty — a transcript of `"  "` is not content.
 */
function present(fields: readonly (CopyableField | null)[]): CopyableField[] {
  return fields.filter((f): f is CopyableField => f !== null && f.value.trim().length > 0);
}

function field(
  id: string,
  label: string,
  value: string | undefined | null,
  source: ContentSource,
): CopyableField | null {
  return value == null ? null : { id, label, value, source };
}

/**
 * Only what each helper actually reads.
 *
 * Structural rather than importing the model types, because the screens do not all pass
 * the same shape — the parts screen holds an `FSPart` whose `frequency` is optional,
 * while `Part` requires it. Demanding a whole model for four string fields would couple
 * this to properties it never touches and break on exactly that kind of near-miss.
 */
export interface EntryContent {
  title?: string;
  transcript: string;
  parts?: Array<{ name: string; roleCategory: string }>;
  analysis?: { mood?: { primary?: string }; themes?: string[]; summary?: string; reflection?: string };
}

export interface PartContent {
  name: string;
  roleCategory: string;
  description?: string;
  summary?: string;
}

export interface MentionContent {
  name?: string;
  canonicalName?: string;
  type?: string;
  relationship?: string;
  summary?: string;
}

export interface InsightContent {
  title: string;
  body: string;
  detailBody?: string;
  /** GOO-455: cited entries — labels for flattened citation tokens. */
  evidence?: ReadonlyArray<{ id: string; title?: string; createdAt?: Date }>;
}

/** Copyable fields for the entry detail screen. */
export function entryFields(entry: EntryContent): CopyableField[] {
  const themes = entry.analysis?.themes ?? [];
  const parts = entry.parts ?? [];
  return present([
    field('title', 'Title', entry.title, 'goodparts'),
    field('transcript', 'Transcript', entry.transcript, 'you'),
    field('reflection', 'Reflection', entry.analysis?.reflection, 'goodparts'),
    field('summary', 'Summary', entry.analysis?.summary, 'goodparts'),
    field('mood', 'Mood', entry.analysis?.mood?.primary, 'goodparts'),
    field('themes', 'Themes', themes.join(', '), 'goodparts'),
    // Name and role, because a bare list of names loses what the analysis actually said.
    field('parts', 'Parts noticed', parts.map((p) => `${p.name} (${p.roleCategory})`).join(', '), 'goodparts'),
  ]);
}

/** Copyable fields for the part detail screen. */
export function partFields(part: PartContent): CopyableField[] {
  return present([
    field('name', 'Name', part.name, 'you'),
    field('role', 'Role', part.roleCategory, 'goodparts'),
    // summary is the cumulative profile; description is the latest-entry one. Preferring
    // summary matches what the screen itself shows.
    field('summary', 'Summary', part.summary ?? part.description, 'goodparts'),
  ]);
}

/**
 * Copyable fields for the mention detail screen.
 *
 * `name` is sourced to the user because a mention can be renamed (GOO-348) — and once it
 * has been, the name is theirs rather than the detector's. Treating it as generated would
 * mislabel the one field they most likely chose themselves.
 */
export function mentionFields(mention: MentionContent): CopyableField[] {
  return present([
    field('name', 'Name', mention.name ?? mention.canonicalName, 'you'),
    field('type', 'Type', mention.type, 'goodparts'),
    field('relationship', 'Relationship', mention.relationship, 'goodparts'),
    field('summary', 'Summary', mention.summary, 'goodparts'),
  ]);
}

/** Copyable fields for an insight. Both halves are the model's. GOO-455:
 *  entry-citation tokens flatten to their evidence labels — copied text must
 *  read as prose, not carry internal ids. */
export function insightFields(insight: InsightContent): CopyableField[] {
  const evidence = insight.evidence ?? [];
  const body = plainEntryRefs(insight.body, evidence);
  const detail = insight.detailBody ? plainEntryRefs(insight.detailBody, evidence).trim() : undefined;
  return present([
    field('title', 'Title', insight.title, 'goodparts'),
    field('body', 'Insight', body, 'goodparts'),
    field('detail', 'Expanded insight', detail && detail !== body.trim() ? detail : null, 'goodparts'),
  ]);
}

/**
 * The provenance line appended to shared text that includes generated content.
 *
 * One line, at the end, and only when there is generated content to account for. Naming
 * the app rather than the model, because "GoodParts" is what the reader can act on.
 */
export const GENERATED_NOTE = 'Reflections written by GoodParts from my journal entry.';

/**
 * Compose the text for a SHARE, which is different from a copy.
 *
 * A copy is one field the user picked, going somewhere they are already typing — it stays
 * verbatim, with nothing appended, because they know what they tapped.
 *
 * A share leaves the device and lands in front of someone else, so it carries headings and
 * a provenance line. The reader did not choose any of this and cannot tell the user's
 * words from a model's reading of them without being told.
 *
 * The note appears only when generated content is actually included — sharing a transcript
 * alone is entirely the user's own writing and needs no disclaimer.
 */
export function composeShareText(
  heading: string | null,
  fields: readonly CopyableField[],
): string {
  const usable = fields.filter((f) => f.value.trim().length > 0);
  if (usable.length === 0) return '';

  const blocks = usable.map((f) => `${f.label}\n${f.value.trim()}`);
  const body = blocks.join('\n\n');
  const head = heading && heading.trim().length > 0 ? `${heading.trim()}\n\n` : '';
  const note = usable.some((f) => f.source === 'goodparts') ? `\n\n${GENERATED_NOTE}` : '';
  return `${head}${body}${note}`;
}

/**
 * The fields a share includes by default: everything present.
 *
 * Separated from {@link composeShareText} so the default is one named decision rather
 * than an assumption buried in a call site — and so narrowing it later (to the user's own
 * words only, say) is a change in one place with a test attached.
 */
export function defaultShareFields(fields: readonly CopyableField[]): CopyableField[] {
  return [...fields];
}

/**
 * The menu trigger's accessible name. It says what the sheet holds: copy and share, copy only for
 * content that is never shared (an unsent letter, GOO-787), or actions when there is nothing to copy.
 */
export function contentMenuTriggerLabel(hasFields: boolean, shareable: boolean, contentLabel: string): string {
  if (!hasFields) return `Options for this ${contentLabel}`;
  return shareable ? `Copy or share this ${contentLabel}` : `Copy from this ${contentLabel}`;
}

/**
 * The trigger's hint, matching what the sheet actually contains. Actions below the fields are named
 * in the caller's words (`actionsClause`), so their copy is reviewed with the feature that adds
 * them: the entry's Delete entry clause lives in deleteEntryCopy.ts (GOO-1040).
 */
export function contentMenuTriggerHint(hasFields: boolean, shareable: boolean, actionsClause?: string): string {
  if (!hasFields) return 'Opens a menu of actions';
  const base = shareable ? 'Opens a menu of things you can copy or share' : 'Opens a menu of things you can copy';
  return actionsClause ? `${base}, ${actionsClause}` : base;
}
