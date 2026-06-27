// GoodParts V2 — Data model

export interface JournalEntry {
  id: string;
  transcript: string;
  status: string;
  title?: string;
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
  /** Cumulative LLM profile synthesized across all entries (vs latest-only description). */
  summary?: string;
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
