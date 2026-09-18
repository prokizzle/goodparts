/**
 * Crisis-language detection over an entry's finished text (GOO-649).
 *
 * A phrase lexicon, matched on whole words over normalized text. Deterministic and entirely
 * on-device. It answers one question, whether to show the crisis resources card, and
 * returns a category label, never a score (decision 018: no metric surface on inner
 * experience).
 *
 * Two choices here are deliberate; decision 019 records why:
 * - No negation handling. "I'm not suicidal" still flags. A false alarm costs one quiet
 *   card; a miss could cost far more, and negation rules also swallow phrasings like
 *   "I'm not sure I want to live".
 * - Nothing is reported. No breadcrumb, event or log records that a user's entry matched:
 *   that fact is itself sensitive health information.
 *
 * Phrases are written in natural English and normalized once at load, through the same
 * function as the text, so "don't", "don’t" and Whisper's "dont" all match.
 */

export type CrisisCategory = 'suicidal' | 'self_harm' | 'not_wanting_to_exist';

export type CrisisSignal =
  | { readonly detected: false }
  | { readonly detected: true; readonly category: CrisisCategory };

/** Checked in key order; the first category with a match wins. */
export const CRISIS_LEXICON: Readonly<Record<CrisisCategory, readonly string[]>> = Object.freeze({
  suicidal: Object.freeze([
    'suicidal',
    'suicide',
    'kill myself',
    'killing myself',
    'end my life',
    'ending my life',
    'take my own life',
    'want to die',
    'wanna die',
    'wish i was dead',
    'wish i were dead',
    'wanted to die',
    'want to be dead',
    'better off dead',
    'end it all',
    'take my life',
    'taking my life',
  ]),
  self_harm: Object.freeze([
    'hurt myself',
    'hurting myself',
    'harm myself',
    'harming myself',
    'self harm',
    'cut myself',
    'cutting myself',
    'burn myself',
    'self harming',
    'self harmed',
    'selfharm',
  ]),
  not_wanting_to_exist: Object.freeze([
    "don't want to be here anymore",
    "don't want to exist",
    'better off without me',
    "better off if i wasn't here",
    'no reason to live',
    "can't go on anymore",
    'not worth living',
    'disappear forever',
    "don't want to live",
    'not sure i want to live',
    "don't want to be alive",
    'cannot go on anymore',
  ]),
});

const NO_SIGNAL: CrisisSignal = Object.freeze({ detected: false });

export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/['‘’ʼ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Space-padded so `includes` only matches whole words: " kill myself " is not in " skill myself ". */
const pad = (text: string) => ` ${normalizeForMatch(text)} `;

const MATCHERS = (Object.keys(CRISIS_LEXICON) as CrisisCategory[]).map((category) => ({
  category,
  phrases: CRISIS_LEXICON[category].map(pad),
}));

export function detectCrisisSignal(texts: readonly (string | null | undefined)[]): CrisisSignal {
  const haystacks = texts.filter((text): text is string => typeof text === 'string').map(pad);
  for (const { category, phrases } of MATCHERS) {
    if (phrases.some((phrase) => haystacks.some((haystack) => haystack.includes(phrase)))) {
      return { detected: true, category };
    }
  }
  return NO_SIGNAL;
}
