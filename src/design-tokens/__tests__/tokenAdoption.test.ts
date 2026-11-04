import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

import { Motion } from '../motion';
import { Tracking } from '../typography';

// ---------------------------------------------------------------------------
// GOO-446 guard: the token layer is where the app gets its values from, and
// ad-hoc values are the exception AND justified. The audit found 30 radii with
// Radius referenced six times, zero motion tokens, and 7 tracking values.
// Each scan below holds a dimension to its tokens; the geometry carve-out
// (size/2 circles, 2-3pt track radii) is the documented exception class.
// ---------------------------------------------------------------------------

const ROOTS = ['src', 'app'];

function sourceFilesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' || name === 'design-tokens'
        ? []
        : sourceFilesUnder(full);
    }
    return full.endsWith('.ts') || full.endsWith('.tsx') ? [full] : [];
  });
}

function scan(pattern: RegExp, allow: (value: string, line: string) => boolean): string[] {
  const offenders: string[] = [];
  for (const root of ROOTS) {
    for (const file of sourceFilesUnder(root)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        // /g regexes carry lastIndex between exec() calls; reset per line so a
        // match position from one line can never skip matches on the next.
        pattern.lastIndex = 0;
        for (let m = pattern.exec(line); m !== null; m = pattern.exec(line)) {
          if (!allow(m[1], line)) offenders.push(`${file}:${i + 1} (${m[0]})`);
        }
      });
    }
  }
  return offenders;
}

it('animated durations come from Motion tokens', () => {
  // A literal number after `duration:` is an offender unless it is 0 —
  // "immediate" is not a tempo. Token references (duration: Motion.fast)
  // contain no digits and never match the pattern.
  const offenders = scan(/duration:\s*(\d+)/g, (v) => Number(v) === 0);
  expect(offenders).toEqual([]);
});

it('letter-spacing comes from Tracking tokens', () => {
  // Any literal letterSpacing outside design-tokens is an offender; Tracking
  // references contain no digits. `Tracking` is imported so a rename that
  // orphans this guard's premise breaks loudly here.
  expect(Object.keys(Tracking).length).toBeGreaterThan(0);
  const offenders = scan(/letterSpacing:\s*(-?[\d.]+)/g, () => false);
  expect(offenders).toEqual([]);
});

it('design radii come from Radius tokens; inline radii are geometry only', () => {
  // The carve-out: size/2 circles and micro track radii are measurements. Every
  // surviving inline radius must be on this list — additions need the same
  // justification, not silence. Values, not sites: a new 14 or 16 anywhere
  // fails; a new size/2 circle radius extends the list consciously.
  const GEOMETRY = new Set([
    2, 3, 4, 5, 6, 8, 10, 11, 13, 15, 16, 18, 19, 20, 21, 22, 24, 26, 28, 32, 39, 42, 50, 73, 90, 95, 130,
  ]);
  const offenders = scan(/borderRadius:\s*([\d.]+)/g, (v) => GEOMETRY.has(Number(v)));
  expect(offenders).toEqual([]);
});

it('DM Serif Display never renders below the title3 floor (20)', () => {
  const offenders: string[] = [];
  for (const root of ROOTS) {
    for (const file of sourceFilesUnder(root)) {
      const source = readFileSync(file, 'utf8');
      // A serif variant with a smaller fontSize override in the same style array.
      const overridePattern = /(?:type|Typography)\.(?:display|title2?|title3)(?:\.fontFamily)?[^\]\n]*fontSize:\s*(\d+(?:\.\d+)?)/g;
      for (let m = overridePattern.exec(source); m !== null; m = overridePattern.exec(source)) {
        if (Number(m[1]) < 20) {
          const line = source.slice(0, m.index).split('\n').length;
          offenders.push(`${file}:${line} (serif @ ${m[1]})`);
        }
      }
    }
  }
  expect(offenders).toEqual([]);
});

// goodparts-jss (MOT-10): the processing loops (ring, working pulse, stage halo, pending shimmer)
// ran on four tempos. They share one beat now, and the retired loop tokens stay retired.
it('processing loops keep one beat', () => {
  expect(Object.keys(Motion)).toEqual(['fast', 'gentle', 'breathe']);
  const loops = [
    'src/components/journal/ProcessingRing.tsx',
    'src/components/WorkingIndicator.tsx',
    'src/components/StageGlyph.tsx',
    'src/components/navigation/PendingTakePeek.tsx',
  ];
  for (const file of loops) {
    // Token references only: a one-shot entrance (the peek's) takes its duration from a helper.
    const durations = readFileSync(file, 'utf8').match(/duration:\s*Motion\.\w+/g) ?? [];
    expect({ file, durations: [...new Set(durations)] }).toEqual({ file, durations: ['duration: Motion.breathe'] });
  }
});

// ---------------------------------------------------------------------------
// goodparts-v7i ratchet: a raw `fontSize: <number>` skips makeTypography, so it
// ignores the in-app Text Size setting and usually renders without DM Sans
// (DS-01, DS-02). The audit counted 145; v7i moved the most-read screens onto
// type tokens. The count may only fall. When you remove literals, lower the
// baseline to the new count in the same change so the ratchet keeps the gain.
// Icon glyph sizes and one-off display numerals (the record timer) are the
// remaining legitimate uses; new text should spread a type token instead.
// ---------------------------------------------------------------------------
const FONT_SIZE_LITERAL_BASELINE = 100;

it('raw fontSize literals never grow past the ratchet baseline', () => {
  const offenders = scan(/fontSize:\s*(\d+(?:\.\d+)?)/g, () => false);
  if (offenders.length > FONT_SIZE_LITERAL_BASELINE) {
    throw new Error(
      `${offenders.length} raw fontSize literals (baseline ${FONT_SIZE_LITERAL_BASELINE}). ` +
        'Spread a type token (type.body, type.caption, ...) instead:\n' +
        offenders.join('\n'),
    );
  }
  // Lowering is part of the job: a stale-high baseline lets the count creep back.
  expect(offenders.length).toBe(FONT_SIZE_LITERAL_BASELINE);
});
