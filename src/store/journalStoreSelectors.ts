import { createSelector } from 'reselect';
import {
  mapEntriesForDisplay,
  pickInsight,
  partitionJobs,
  formatLastEntryLabel,
} from '../components/journal/selectors';
import { generatePrompts, type PromptSeed } from '../components/journal/promptGenerator';
import type { PipelineJob } from '../data/pipeline';
import { knownLivedTakes, type LivedTake } from '../data/entryProvenance';
import type { InsightEvidenceEntry, InsightPartReference } from '../data/model';

// ---------------------------------------------------------------------------
// Zustand state shape (minimal slice we select from)
// ---------------------------------------------------------------------------

interface StoreSlice {
  entries: Array<{
    id: string;
    transcript: string;
    status: string;
    partsCount?: number;
    parts?: Array<{ name: string; roleCategory: string }>;
    createdAt?: Date;
    updatedAt?: Date;
    analysis?: { mood?: { primary?: string }; summary?: string };
    analysisError?: string;
    /** `entries.source` and `occurred_at` (decision 017): imports never count as lived days. */
    source?: string;
    occurredAt?: Date;
  }>;
  /** The newest lived takes apart from the feed; absent or null when the page is all there is. */
  livedTakes?: LivedTake[] | null;
  insights: Array<{
    id: string; type: string; title: string; body: string;
    detailBody?: string;
    // GOO-438: optional to mirror FSInsight — absent means the theme decides.
    icon: string; accentColor?: string; priority: number;
    isRead: boolean; createdAt?: Date;
    evidence: InsightEvidenceEntry[];
    parts: InsightPartReference[];
  }>;
  parts: Array<{ id: string; name: string; roleCategory: string }>;
  mentions: Array<{ id: string; name: string }>;
}

// ---------------------------------------------------------------------------
// Atomic input selectors (identity — just extract the slice)
// ---------------------------------------------------------------------------

export const selectRawEntries = (state: StoreSlice) => state.entries;
export const selectRawInsights = (state: StoreSlice) => state.insights;
export const selectRawParts = (state: StoreSlice) => state.parts;
export const selectRawMentions = (state: StoreSlice) => state.mentions;
export const selectLivedTakes = (state: StoreSlice) => state.livedTakes;

// ---------------------------------------------------------------------------
// Derived selectors — memoized via createSelector
// ---------------------------------------------------------------------------

/** Lived entry dates sorted descending — input to streak + last-entry label. Imported past
 *  writing is left out (decision 017): admitting an export is not a day of journaling. The takes
 *  come from the page and the server's own list, since an import can fill the page (GOO-784). */
export const selectEntryDates = createSelector(
  [selectRawEntries, selectLivedTakes],
  (entries, livedTakes) =>
    knownLivedTakes(entries, livedTakes)
      .map((e) => e.createdAt)
      .filter((d): d is Date => d instanceof Date)
      .sort((a, b) => b.getTime() - a.getTime()),
);

/** Human label for the most recent entry date. */
export const selectLastEntryLabel = createSelector(
  [selectEntryDates],
  (dates) => formatLastEntryLabel(dates[0]),
);

/** Entries mapped to the display shape; empty array when the user has no entries (no demo fallback). */
export const selectDisplayEntries = createSelector(
  [selectRawEntries],
  (entries) => mapEntriesForDisplay(entries),
);

/** Highest-priority real insight, or undefined when the user has none (no demo fallback). */
export const selectTopInsight = createSelector(
  [selectRawInsights],
  (insights) => pickInsight(insights),
);

/**
 * Personalized prompt library woven from the user's parts + mentions. An optional
 * onboarding `seed` (passed as a prop) supplies fallback prompts before any entry
 * exists; generatePrompts ignores it the moment a real part/mention is present, so
 * the seed self-retires. OnboardingProfile is structurally assignable to PromptSeed.
 */
export const selectGeneratedPrompts = createSelector(
  [
    selectRawParts,
    selectRawMentions,
    (_state: StoreSlice, seed?: PromptSeed | null) => seed ?? null,
  ],
  (parts, mentions, seed) =>
    generatePrompts(
      parts.map((p) => ({ id: p.id, name: p.name, roleCategory: p.roleCategory })),
      mentions.map((m) => ({ id: m.id, name: m.name })),
      seed,
    ),
);

// ---------------------------------------------------------------------------
// Job selectors — take the jobs array directly (not from Zustand)
// ---------------------------------------------------------------------------

/** Partitioned job counts; memoized on the jobs array reference. */
export const selectPartitionedJobs = createSelector(
  [(jobs: readonly PipelineJob[]) => jobs],
  partitionJobs,
);
