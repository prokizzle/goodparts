/**
 * The one reader of `prompts.payload` (GOO-941).
 *
 * The worker writes a jsonb object, but until GOO-939's repair every merge payload in
 * production was stored as a JSON *string* scalar, so the reason and suggested name were
 * dropped and the cards fell back to bare names. A string is therefore parsed first; after
 * the repair that branch simply stops being taken. Every field is type-checked on its own, so
 * a malformed row (e.g. `suggestedName: 123`) can never reach the UI and crash on `.trim()`.
 */
export interface PromptPayload {
  /** The merged or renamed name the model proposes. */
  suggestedName?: string;
  confidence?: number;
  /** The model's one-line reason the two might be one, or the name could be clearer. */
  reason?: string;
  /** The entry whose processing raised the prompt, once the worker records it. */
  entryId?: string;
  /** Which writer raised it, e.g. `relationship_guard` or `analyze`. */
  source?: string;
  /** Quote-back data is shown only with its owner-scoped source entry link (GOO-757). */
  subject?: { kind: 'part' | 'person' | 'situation'; id: string };
  quotedSnippet?: string;
  sourceEntryId?: string;
}

function asObject(value: unknown): Record<string, unknown> | null {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

export function parsePromptPayload(value: unknown): PromptPayload | null {
  const v = asObject(value);
  if (!v) return null;
  const out: PromptPayload = {};
  const suggestedName = str(v.suggestedName);
  if (suggestedName !== undefined) out.suggestedName = suggestedName;
  if (typeof v.confidence === 'number') out.confidence = v.confidence;
  const reason = str(v.reason);
  if (reason !== undefined) out.reason = reason;
  const entryId = str(v.entryId)?.trim();
  if (entryId) out.entryId = entryId;
  const source = str(v.source);
  if (source !== undefined) out.source = source;
  const subject = asObject(v.subject);
  const kind = str(subject?.kind);
  const subjectId = str(subject?.id)?.trim();
  if ((kind === 'part' || kind === 'person' || kind === 'situation') && subjectId) {
    out.subject = { kind, id: subjectId };
  }
  const quotedSnippet = str(v.quoted_snippet)?.trim();
  if (source === 'quote_back' && quotedSnippet && quotedSnippet.length <= 180) out.quotedSnippet = quotedSnippet;
  const sourceEntryId = str(v.source_entry_id)?.trim();
  if (source === 'quote_back' && sourceEntryId) out.sourceEntryId = sourceEntryId;
  return out;
}
