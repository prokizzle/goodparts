/**
 * What Home's entry completion card shows and says for its current state (GOO-911, decision 033).
 * Phase-2 items are derived from the card, the store's prompts and the store's entry on every
 * render rather than stored, so the card never disagrees with the prompt list under it.
 */
import {
  buildSummary,
  phase2Keys,
  resolveSubjectName,
  type CompletionSummary,
  type Phase2Items,
  type Phase2Key,
} from './entryChangeSummary';
import type { CompletionCard } from './entryCompletionState';
import { mergeLine, newPromptsSince, type NameSource, type NoveltyPrompt } from './promptNovelty';

/** At most this many "Entry update" announcements per card, so late items never spam. */
export const MAX_PHASE2_ANNOUNCEMENTS = 2;

/** The fields of a store entry (`FSEntry`) the card reads. */
export interface CompletionEntry {
  id: string;
  status: string;
  analysis?: { reflection?: string };
  subject?: { kind: string; id: string };
}

export interface CompletionViewInput {
  card: CompletionCard;
  serverPrompts: readonly NoveltyPrompt[];
  parts: readonly NameSource[];
  mentions: readonly NameSource[];
  /** The card's entry as the store holds it, when it does. */
  storeEntry: CompletionEntry | undefined;
}

export function phase2ItemsFor({ card, serverPrompts, parts, mentions, storeEntry }: CompletionViewInput): Phase2Items {
  const novelty = newPromptsSince(card.baselinePromptKeys, serverPrompts);
  const names = {
    parts: [...parts, ...(card.findings?.parts ?? [])],
    people: [...mentions, ...(card.findings?.people ?? [])],
  };
  return {
    insightCount: card.findings?.insightIds.length ?? 0,
    promptCount: novelty.answerableCount,
    reflectionReady: Boolean(card.findings?.reflection || storeEntry?.analysis?.reflection?.trim()),
    // Once each: two prompts can read the same (nameless fallbacks, or one pair asked twice).
    mergeLines: [...new Set(novelty.mergeCandidates.map((c) => mergeLine(c, names)))],
  };
}

export function completionSummaryFor(input: CompletionViewInput): CompletionSummary {
  const { card, parts, mentions, storeEntry } = input;
  const subject = card.findings?.subject ?? storeEntry?.subject ?? null;
  return buildSummary({
    subjectName: resolveSubjectName(subject, { parts, mentions }, card.findings),
    findings: card.findings,
    loadState: card.loadState,
    phase2: phase2ItemsFor(input),
    watching: !card.windowClosed,
  });
}

/** The one haptic and phase-1 announcement: once, on a focused, active Home, after the first read. */
export function shouldGivePhase1(card: CompletionCard, homeActive: boolean): boolean {
  return card.feedbackEligible && !card.phase1Given && card.loadState !== 'loading' && homeActive;
}

/** Late items to announce now: ones not yet spoken, on a card that has spoken phase 1. */
export function phase2ToSpeak(card: CompletionCard, items: Phase2Items, homeActive: boolean): Phase2Key[] {
  const allowed = card.feedbackEligible
    && card.phase1Given
    && homeActive
    && card.phase2Announcements < MAX_PHASE2_ANNOUNCEMENTS;
  return allowed ? phase2Keys(items).filter((key) => !card.spokenPhase2.includes(key)) : [];
}
