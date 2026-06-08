// GoodParts V2 — Data model

import { roleCategoryToColor } from '../design-tokens/colors';

export interface JournalEntry {
  id: string;
  transcript: string;
  status: string;
  partsCount: number;
  parts?: Array<{ name: string; roleCategory: string }>;
  createdAt?: Date;
  updatedAt?: Date;
  analysis?: {
    mood?: { primary?: string };
    themes?: string[];
    summary?: string;
  };
  analysisError?: string;
}

export interface Part {
  id: string;
  name: string;
  canonicalName: string;
  roleCategory: string;
  frequency: number;
  firstSeen?: Date;
  lastSeen?: Date;
  description?: string;
  color: string;
}

export interface Mention {
  id: string;
  name: string;
  canonicalName?: string;
  type: 'person' | 'place' | 'situation' | 'scenario';
  frequency?: number;
  firstMentioned?: Date;
  lastMentioned?: Date;
  summary?: string;
}

export interface Insight {
  id: string;
  type: string;
  title: string;
  body: string;
  priority: number;
  accentColor?: string;
  icon?: string;
  isRead: boolean;
  createdAt?: Date;
}

export const PARTS: Part[] = [
  { id: 'manager', name: 'The Manager', canonicalName: 'the_manager', roleCategory: 'manager', frequency: 23, description: 'The part that keeps everything organized and under control.', color: roleCategoryToColor('manager') },
  { id: 'not-enough', name: 'Not-enough', canonicalName: 'not_enough', roleCategory: 'exile', frequency: 18, description: 'A quiet voice that whispers you haven\'t done enough.', color: roleCategoryToColor('exile') },
  { id: 'inner-critic', name: 'Inner Critic', canonicalName: 'inner_critic', roleCategory: 'firefighter', frequency: 15, description: 'Steps in fast when vulnerability surfaces.', color: roleCategoryToColor('firefighter') },
  { id: 'the-wanderer', name: 'The Wanderer', canonicalName: 'the_wanderer', roleCategory: 'exile', frequency: 11, description: 'Daydreams about different lives, other paths.', color: roleCategoryToColor('exile') },
  { id: 'soft-self', name: 'Soft Self', canonicalName: 'soft_self', roleCategory: 'self', frequency: 8, description: 'The part that holds compassion for all the others.', color: roleCategoryToColor('self') },
];

export const ENTRIES: JournalEntry[] = [
  { id: 'e1', transcript: 'The Manager was loud this morning. Three things due by noon and I could feel the knot forming before my feet hit the floor.', status: 'enriched', partsCount: 1, parts: [{ name: 'The Manager', roleCategory: 'manager' }], analysis: { summary: 'The Manager was loud this morning. Three things due by noon and I could feel the knot forming before my feet hit the floor.' } },
  { id: 'e2', transcript: 'Not-enough showed up during the team call. Sarah presented her quarter and I felt the familiar tightening.', status: 'enriched', partsCount: 1, parts: [{ name: 'Not-enough', roleCategory: 'exile' }], analysis: { summary: 'Not-enough showed up during the team call. Sarah presented her quarter and I felt the familiar tightening.' } },
  { id: 'e3', transcript: 'Soft Self made an appearance on the walk. No agenda, just noticing the light through the leaves.', status: 'enriched', partsCount: 1, parts: [{ name: 'Soft Self', roleCategory: 'self' }], analysis: { mood: { primary: 'calm' }, summary: 'Soft Self made an appearance on the walk. No agenda, just noticing the light through the leaves.' } },
  { id: 'e4', transcript: 'Performer was dialed to eleven before the dinner party. Outfit changes, checking the playlist.', status: 'analyzing', partsCount: 0, analysis: undefined },
  { id: 'e5', transcript: 'The Wanderer wouldn\'t settle. Every task I opened, my mind drifted to the coast.', status: 'failed', partsCount: 0, analysisError: 'Transcription quality too low for analysis.' },
];

export const MENTIONS: Mention[] = [
  { id: 'm1', name: 'Mom', type: 'person', frequency: 8, summary: 'Appears in entries about family, expectation, and warmth.' },
  { id: 'm2', name: 'The office', type: 'place', frequency: 14, summary: 'The open floor plan, the hum of fluorescent lights.' },
  { id: 'm3', name: 'Performance review', type: 'situation', frequency: 6, summary: 'The annual review cycle and its aftershocks.' },
];

export const INSIGHTS: Insight[] = [
  { id: 'i1', type: 'pattern', title: 'The Manager and the mornings', body: 'Across your last seven entries, the Manager appears most often in morning journaling — usually alongside Not-enough.', priority: 3, accentColor: '#5c6b5a', isRead: false },
  { id: 'i2', type: 'arrival', title: 'Soft Self has been arriving', body: 'In the last two weeks, a new presence has shown up in your entries. You named it Soft Self.', priority: 2, accentColor: '#7a8b6e', isRead: false },
  { id: 'i3', type: 'shift', title: 'Critic and Performer, intertwined', body: 'Inner Critic and Performer tend to show up together in social or high-stakes situations.', priority: 1, accentColor: '#c4956a', isRead: false },
  { id: 'i4', type: 'prompt', title: 'What does Not-enough need?', body: 'Not-enough has shown up in 18 entries. It is your most frequent visitor. What is it protecting?', priority: 0, accentColor: '#8b6b5a', isRead: false },
];
