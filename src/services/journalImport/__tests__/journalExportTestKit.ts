import { readFileSync } from 'fs';
import { join } from 'path';

import type { JournalParseOptions, JournalParseResult } from '../journalImportTypes';

// UTC-7, and "now" at noon UTC on 2026-09-29, so every fixture date is in range.
export const OPTIONS: JournalParseOptions = {
  nowMs: Date.UTC(2026, 8, 29, 12),
  utcOffsetMinutes: -420,
};

export function fixture(name: string): string {
  return readFileSync(join(__dirname, 'fixtures', name), 'utf8');
}

export function codes(warnings: readonly { code: string }[]): string[] {
  return warnings.map((w) => w.code);
}

/** Entries reduced to what the assertions read, so a failure diff stays short. */
export function summarize(result: JournalParseResult) {
  if (!result.ok) return { ok: false as const, failure: result.failure.code, warnings: codes(result.warnings) };
  return {
    ok: true as const,
    warnings: codes(result.warnings),
    entries: result.entries.map((e) => ({
      text: e.text,
      occurredAt: e.occurredAt,
      sourceFormat: e.sourceFormat,
      parseWarnings: codes(e.parseWarnings),
    })),
  };
}
