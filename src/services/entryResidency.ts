/**
 * The lines of an entry's "Where this entry lives" block (GOO-596), from public.entry_provenance.
 *
 * Pure. The RPC re-reads the server's facts at call time; this decides which approved line each
 * fact earns (entryResidencyCopy). The rules that keep it honest:
 *   - "deleted" only when the stored delete time and the live re-read both say so;
 *   - a fact this read cannot establish is unknown or unchecked, never gone;
 *   - an answer this build cannot read is the same as no answer: every line unchecked.
 * A field a newer migration adds may be missing on an older database (`spoken`, before GOO-596
 * PR2): missing reads as unknown, never as false.
 */
import {
  ANALYSIS_PROVIDER_NAMES,
  ANALYSIS_REGION_NAMES,
  ENTRY_RESIDENCY_COPY as COPY,
  UNNAMED_ANALYSIS_PROVIDER,
} from '../components/journal/entryResidencyCopy';
import { IMPORTED_ENTRY_SOURCE } from '../data/entryProvenance';

/** The routes the phone may report (record_entry_audio_route). The upload route is the server's. */
export type ReportedAudioRoute = 'device_whisper' | 'assemblyai_eu_direct';
export type AudioRoute = ReportedAudioRoute | 'assemblyai_eu_upload';

/**
 * Takes created before this went out without a reported route, so "older than these records" is
 * true of them. After it, a take with no route lost the phone's second write, and reads only as
 * unknown. Set to the time the OTA that reports routes was published; earlier is the safe error
 * (a pre-OTA take then reads as unknown, which is still true).
 */
export const ROUTE_REPORTED_SINCE = new Date('2026-10-25T00:00:00Z');

export interface EntryResidencyFacts {
  readonly checkedAt: Date;
  readonly source: string | null;
  readonly transcript: { readonly stored: boolean; readonly sealed: boolean };
  readonly audio: {
    readonly route: AudioRoute | null;
    /** Undefined: the database predates the field, so whether the entry was spoken is unknown. */
    readonly spoken: boolean | undefined;
    readonly uploaded: boolean;
    readonly inFlight: boolean;
    /** Null: the entry has no key to look the object up by (a legacy upload), so unknown. */
    readonly inBucket: boolean | null;
    readonly handedOffAt: Date | null;
    readonly deletedAt: Date | null;
  };
  readonly analysis: readonly { readonly provider: string | null; readonly region: string | null }[];
}

const ROUTES: readonly AudioRoute[] = ['device_whisper', 'assemblyai_eu_direct', 'assemblyai_eu_upload'];

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTextOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';

function isBooleanOrNull(v: unknown): v is boolean | null {
  return v === null || typeof v === 'boolean';
}

function timeOrNull(v: unknown): Date | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'string') return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function parseAudio(a: unknown): EntryResidencyFacts['audio'] | null {
  if (!isObject(a)) return null;
  const route = a.route;
  if (route !== null && !ROUTES.includes(route as AudioRoute)) return null;
  const handedOffAt = timeOrNull(a.handed_off_at);
  const deletedAt = timeOrNull(a.deleted_at);
  if (handedOffAt === undefined || deletedAt === undefined) return null;
  if (typeof a.uploaded !== 'boolean' || typeof a.in_flight !== 'boolean' || !isBooleanOrNull(a.in_bucket)) {
    return null;
  }
  return {
    route: route as AudioRoute | null,
    spoken: typeof a.spoken === 'boolean' ? a.spoken : undefined,
    uploaded: a.uploaded,
    inFlight: a.in_flight,
    inBucket: a.in_bucket,
    handedOffAt,
    deletedAt,
  };
}

function parseAnalysis(rows: unknown): EntryResidencyFacts['analysis'] | null {
  if (!Array.isArray(rows)) return null;
  const parsed = rows.map((r) =>
    isObject(r) && isTextOrNull(r.provider) && isTextOrNull(r.region) ? { provider: r.provider, region: r.region } : null,
  );
  return parsed.every((r) => r !== null) ? (parsed as EntryResidencyFacts['analysis']) : null;
}

/** The RPC's answer, or null for one that is not found, or not readable by this build. */
export function parseEntryResidency(raw: unknown): EntryResidencyFacts | null {
  if (!isObject(raw) || raw.found !== true) return null;
  const checkedAt = timeOrNull(raw.checked_at);
  const t = raw.transcript;
  const audio = parseAudio(raw.audio);
  const analysis = parseAnalysis(raw.analysis);
  if (!checkedAt || !isObject(t) || typeof t.stored !== 'boolean' || typeof t.sealed !== 'boolean') return null;
  if (!audio || !analysis || !isTextOrNull(raw.source ?? null)) return null;
  return {
    checkedAt,
    source: (raw.source as string | null | undefined) ?? null,
    transcript: { stored: t.stored, sealed: t.sealed },
    audio,
    analysis,
  };
}

export interface EntryResidencyView {
  readonly lines: readonly string[];
  /** Null when nothing was checked, so no "Checked {time}" is claimed. */
  readonly footer: string | null;
}

export interface EntryResidencyInput {
  /** Null: the read failed, the RPC is missing, or the entry was not found. */
  readonly facts: EntryResidencyFacts | null;
  readonly createdAt: Date | undefined;
  /** Whether a take's WAV for this entry is still on this phone. */
  readonly localCopy: boolean;
  readonly formatWhen: (at: Date) => string;
  readonly formatTime: (at: Date) => string;
}

function transcriptLine(t: EntryResidencyFacts['transcript']): string[] {
  if (!t.stored) return [];
  return [t.sealed ? COPY.transcriptEncrypted : COPY.transcriptStored];
}

function uploadLines(a: EntryResidencyFacts['audio'], formatWhen: (at: Date) => string): string[] | null {
  if (a.inFlight) return [COPY.recordingWaiting];
  if (a.inBucket) return [COPY.recordingStillStored];
  // Not looked up, so neither "deleted" nor "no longer in our store" can be said: unknown.
  if (a.inBucket === null || !a.handedOffAt) return null;
  if (a.deletedAt) {
    return [COPY.recordingDeleted(formatWhen(a.handedOffAt), formatWhen(a.deletedAt)), COPY.providerDisclosure];
  }
  return [COPY.recordingGoneUntimed(formatWhen(a.handedOffAt)), COPY.providerDisclosure];
}

function unknownRecording(createdAt: Date | undefined): string {
  return createdAt && createdAt < ROUTE_REPORTED_SINCE ? COPY.recordingOlder : COPY.recordingUnknown;
}

function recordingLines(facts: EntryResidencyFacts, input: EntryResidencyInput): string[] {
  const a = facts.audio;
  if (facts.source === IMPORTED_ENTRY_SOURCE || (a.spoken === false && !a.uploaded)) return [COPY.noRecording];
  if (a.route === 'device_whisper') return [COPY.recordingOnPhone];
  if (a.route === 'assemblyai_eu_direct') return [COPY.recordingDirect, COPY.providerDisclosure];
  if (a.route === 'assemblyai_eu_upload' || a.uploaded) {
    const lines = uploadLines(a, input.formatWhen);
    if (lines) return lines;
  }
  return [unknownRecording(input.createdAt)];
}

function analysisLine(row: EntryResidencyFacts['analysis'][number]): string {
  const name = (row.provider && ANALYSIS_PROVIDER_NAMES[row.provider]) || UNNAMED_ANALYSIS_PROVIDER;
  const region = row.region ? ANALYSIS_REGION_NAMES[row.region] : undefined;
  return region ? COPY.analysisBy(name, region) : COPY.analysisRegionUnknown(name);
}

function analysisLines(rows: EntryResidencyFacts['analysis']): string[] {
  if (rows.length === 0) return [COPY.analysisNone];
  return [...new Set(rows.map(analysisLine))];
}

export function entryResidencyView(input: EntryResidencyInput): EntryResidencyView {
  const local = input.localCopy ? [COPY.localCopy] : [];
  const { facts } = input;
  if (!facts) {
    return { lines: [COPY.transcriptUnchecked, COPY.recordingUnchecked, ...local, COPY.analysisUnchecked], footer: null };
  }
  return {
    lines: [...transcriptLine(facts.transcript), ...recordingLines(facts, input), ...local, ...analysisLines(facts.analysis)],
    footer: COPY.footer(input.formatTime(facts.checkedAt)),
  };
}

/** "Oct 24, 2026, 9:41 PM" in the phone's locale. */
export function formatResidencyWhen(at: Date): string {
  return at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** "9:41 PM" in the phone's locale. */
export function formatResidencyTime(at: Date): string {
  return at.toLocaleTimeString(undefined, { timeStyle: 'short' });
}

/** The phone's report for a take its transcriber produced, or null when it reports nothing. */
export function reportedRouteFor(transcriberId: string): ReportedAudioRoute | null {
  if (transcriberId === 'whisperOnDevice') return 'device_whisper';
  if (transcriberId === 'cloudAssemblyAI') return 'assemblyai_eu_direct';
  return null;
}
