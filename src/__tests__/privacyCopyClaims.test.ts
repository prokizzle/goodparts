import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { CLOUD_DISCLOSURE_FULL, CLOUD_DISCLOSURE_SUMMARY } from '../services/cloudDisclosure';

/**
 * The app's privacy claims stay inside what the published policy says (GOO-868, GOO-878).
 *
 * GOO-666 finding E10: the training opt-out reaches our AssemblyAI account, not every use
 * AssemblyAI's terms allow, and EU is its processing endpoint while account metadata and logs
 * may be processed in the US. So the app says the account is opted out, or that we never use
 * the words to train AI, and names the EU endpoint rather than calling the provider EU-only.
 */

const ROOT = join(__dirname, '..', '..');
const SOURCE = /\.(ts|tsx)$/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return SOURCE.test(name) ? [path] : [];
  });
}

const OVERCLAIMS: readonly RegExp[] = [
  /never used to train/i,
  /never used for training/i,
  /permit (model )?training/i,
  /AssemblyAI \(EU\)/,
  // GOO-887 retired the gateway; analysis runs on Amazon Bedrock in us-east-1.
  /AI Gateway/i,
  /inference providers/i,
  /OpenRouter/i,
  /DeepInfra/i,
  // The web subprocessor list (GOO-885) says Bedrock refuses retaining models and our account
  // keeps no copy; it makes no flat claim that AWS stores nothing.
  /(not|never) (stored|retained|kept) by (AWS|Amazon)/i,
  /(AWS|Amazon|Bedrock) (does not|doesn't|never) (store|retain|keep)s?/i,
  // Journal text is stored by Supabase and our processing worker runs on AWS (GOO-996);
  // Google Cloud keeps only a temporary callback relay and the legacy Firebase backend
  // (subprocessors.json: Supabase "database and file storage").
  /stored (and processed )?(using|on|in|by) Google Cloud/i,
  /worker (runs )?on Google Cloud/i,
  // Refusal is conditional on our account's retention-mode setting, not unconditional Bedrock behaviour.
  /(?<!under which )Bedrock refuses/,
];

describe('in-app privacy claims', () => {
  const files = [...sources(join(ROOT, 'src')), ...sources(join(ROOT, 'app'))];

  it.each(OVERCLAIMS.map((pattern) => [String(pattern), pattern] as const))(
    'no shipped source claims %s',
    (_label, pattern) => {
      const hits = files.filter((file) => pattern.test(readFileSync(file, 'utf8')));
      expect(hits.map((file) => relative(ROOT, file))).toEqual([]);
    },
  );
});

/** Store-facing text the owner pastes into App Store Connect is held to the same claims. */
function storeTexts(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return storeTexts(path);
    return /\.(json|txt)$/.test(name) ? [path] : [];
  });
}

describe('store privacy claims', () => {
  const files = storeTexts(join(ROOT, 'docs', 'app-store'));

  it('scans the store metadata and reviewer notes', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(OVERCLAIMS.map((pattern) => [String(pattern), pattern] as const))(
    'no store text claims %s',
    (_label, pattern) => {
      const hits = files.filter((file) => pattern.test(readFileSync(file, 'utf8')));
      expect(hits.map((file) => relative(ROOT, file))).toEqual([]);
    },
  );
});

/** Where journal text is analysed, in the GOO-885 web wording (subprocessors.json). */
describe('Amazon Bedrock analysis disclosure', () => {
  const BEDROCK_CLAIMS: readonly RegExp[] = [
    /analysed by AI models on Amazon Bedrock, both on Amazon Web Services \(AWS\) in the US East \(N\. Virginia\) region, us-east-1/,
    /data retention mode to none, under which Bedrock refuses any model that would need to store prompts or outputs/,
    /model invocation logging is off, so our AWS account keeps no copy of them/,
  ];
  const surfaces = {
    'privacy screen': readFileSync(join(ROOT, 'app', 'settings', 'privacy.tsx'), 'utf8'),
    'cloud disclosure': CLOUD_DISCLOSURE_FULL,
  };

  it.each(Object.entries(surfaces))('the %s names Bedrock, its region and its settings', (_label, text) => {
    for (const claim of BEDROCK_CLAIMS) expect(text).toMatch(claim);
  });

  it.each(Object.entries(surfaces))('the %s says Supabase stores journal text and AWS runs the worker', (_label, text) => {
    expect(text).toMatch(/stored by Supabase/);
    // GOO-996: one clause names AWS and the region once for both the worker and Bedrock.
    expect(text).toMatch(
      /processed by our worker and analysed by AI models on Amazon Bedrock, both on Amazon Web Services \(AWS\) in the US East \(N\. Virginia\) region, us-east-1/,
    );
  });

  it('the privacy screen repeats AWS’s own training statement, attributed to AWS', () => {
    expect(surfaces['privacy screen']).toMatch(
      /AWS states that Amazon Bedrock does not use prompts or outputs to train models/,
    );
  });

  it('the App Review notes name Bedrock and us-east-1', () => {
    const notes = readFileSync(join(ROOT, 'docs', 'app-store', 'review-notes.txt'), 'utf8');
    expect(notes).toMatch(/Amazon Bedrock/);
    expect(notes).toMatch(/us-east-1/);
  });
});

/**
 * The first screen of the layered cloud consent (GOO-1003). MHMD RCW 19.373.030(1)(c) asks the
 * request itself to disclose the categories of health data, the purpose, the categories of
 * recipients and how to withdraw; recipient names live in the full text behind "See details".
 */
describe('cloud disclosure summary', () => {
  it('names the categories of data collected', () => {
    expect(CLOUD_DISCLOSURE_SUMMARY).toMatch(/\brecordings\b/);
    expect(CLOUD_DISCLOSURE_SUMMARY).toMatch(/\bjournal text\b/);
    expect(CLOUD_DISCLOSURE_SUMMARY).toMatch(/\bmental-health insights\b/);
  });

  it('names the purpose', () => {
    expect(CLOUD_DISCLOSURE_SUMMARY).toMatch(/to transcribe, store and analyse your journal/);
  });

  it('names the category of recipients', () => {
    expect(CLOUD_DISCLOSURE_SUMMARY).toMatch(/\bcloud service providers\b/);
  });

  it('says how to withdraw, by the Settings path the app shows', () => {
    expect(CLOUD_DISCLOSURE_SUMMARY).toMatch(/withdraw in Settings \u203a Privacy & data/);
  });

  it.each(OVERCLAIMS.map((pattern) => [String(pattern), pattern] as const))(
    'makes no claim %s',
    (_label, pattern) => {
      expect(CLOUD_DISCLOSURE_SUMMARY).not.toMatch(pattern);
    },
  );
});
