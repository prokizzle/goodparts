import {
  CHEVRON_GUTTER,
  chevronVisibility,
  nextPromptIndex,
  pagerMetrics,
  PROMPT_ROTATE_MS,
  promptOptionKey,
  shouldAutoRotate,
  stepPromptIndex,
  canDismissPrompt,
} from '../promptPagerState';

describe('pagerMetrics', () => {
  it('pages at the full container width, since nothing peeks any more', () => {
    const { pageWidth, gutter } = pagerMetrics(360);
    expect(pageWidth).toBe(360);
    expect(gutter).toBe(CHEVRON_GUTTER);
  });

  it('returns a page width that is also the snap interval', () => {
    // Same number drives the page style and scrollTo. Two copies of the arithmetic would
    // be two chances for the pager to snap where the dots disagree.
    const { pageWidth } = pagerMetrics(390);
    expect(pageWidth).toBeGreaterThan(0);
    expect(pagerMetrics(390).pageWidth).toBe(pageWidth);
  });

  it('reserves the same gutter at every width that can afford one', () => {
    // The whole reason the gutter is page padding rather than a laid-out chevron column:
    // it cannot change when a chevron appears or vanishes, so the headline cannot re-wrap
    // under someone mid-read. That only holds if the value is a constant rather than
    // something derived from the width.
    const gutters = [248, 320, 390, 430, 1024].map((w) => pagerMetrics(w).gutter);
    expect(new Set(gutters).size).toBe(1);
    expect(gutters[0]).toBe(CHEVRON_GUTTER);
  });

  it('collapses the gutter exactly at the width where the text would be squeezed', () => {
    // 34pt each side plus a 180pt floor for the prompt itself puts the boundary at 248.
    // Asserted on both sides of it: a threshold tested only from the failing side passes
    // just as well when the constant has drifted.
    expect(pagerMetrics(248).gutter).toBe(CHEVRON_GUTTER);
    expect(pagerMetrics(247).gutter).toBe(0);
  });

  it('drops the gutter rather than squeezing the prompt into a column', () => {
    // Chevrons overlapping text is a worse look than crowding; an unreadable prompt is
    // worse than either.
    const { pageWidth, gutter } = pagerMetrics(200);
    expect(gutter).toBe(0);
    expect(pageWidth).toBe(200);
  });

  it('survives the zero width of a first paint before layout', () => {
    expect(pagerMetrics(0)).toEqual({ pageWidth: 0, gutter: 0 });
    expect(pagerMetrics(Number.NaN)).toEqual({ pageWidth: 0, gutter: 0 });
    expect(pagerMetrics(-40)).toEqual({ pageWidth: 0, gutter: 0 });
  });

  it('never produces a page wider than its container', () => {
    for (const w of [100, 200, 360, 430, 1024]) {
      expect(pagerMetrics(w).pageWidth).toBeLessThanOrEqual(w);
    }
  });
});

describe('chevronVisibility', () => {
  it('hides the chevron that points nowhere', () => {
    expect(chevronVisibility(0, 3)).toEqual({ left: false, right: true });
    expect(chevronVisibility(2, 3)).toEqual({ left: true, right: false });
  });

  it('shows both in the middle', () => {
    expect(chevronVisibility(1, 3)).toEqual({ left: true, right: true });
  });

  it('shows neither when there is nothing to page to', () => {
    expect(chevronVisibility(0, 1)).toEqual({ left: false, right: false });
    expect(chevronVisibility(0, 0)).toEqual({ left: false, right: false });
  });

  it('does NOT wrap, unlike the auto-rotation', () => {
    // nextPromptIndex wraps because the rotation has to keep going somewhere. A chevron is
    // a claim about the scroll view, which genuinely stops at both ends — promising a
    // movement that cannot happen is worse than an absent control.
    expect(nextPromptIndex(2, 3)).toBe(0);
    expect(chevronVisibility(2, 3).right).toBe(false);
  });

  it('recovers from an index the shrinking pool left out of range (GOO-318)', () => {
    expect(chevronVisibility(9, 3)).toEqual({ left: true, right: false });
    expect(chevronVisibility(-5, 3)).toEqual({ left: false, right: true });
    expect(chevronVisibility(Number.NaN, 3)).toEqual({ left: false, right: false });
  });
});

describe('stepPromptIndex', () => {
  it('moves one prompt in the direction tapped', () => {
    expect(stepPromptIndex(1, 3, 1)).toBe(2);
    expect(stepPromptIndex(1, 3, -1)).toBe(0);
  });

  it('clamps at both ends rather than wrapping', () => {
    // Belt-and-braces: the chevron that would produce this tap is not drawn. It exists for
    // a tap racing a pool that shrank underneath it.
    expect(stepPromptIndex(2, 3, 1)).toBe(2);
    expect(stepPromptIndex(0, 3, -1)).toBe(0);
  });

  it('survives an empty or nonsense pool without returning NaN', () => {
    expect(stepPromptIndex(0, 0, 1)).toBe(0);
    expect(stepPromptIndex(Number.NaN, 3, 1)).toBe(1);
    expect(stepPromptIndex(-5, 3, 1)).toBe(1);
  });
});

describe('nextPromptIndex', () => {
  it('advances and wraps', () => {
    expect(nextPromptIndex(0, 3)).toBe(1);
    expect(nextPromptIndex(2, 3)).toBe(0);
  });

  it('stays put when there is nothing to rotate to', () => {
    expect(nextPromptIndex(0, 1)).toBe(0);
    expect(nextPromptIndex(0, 0)).toBe(0);
  });

  it('recovers from an out-of-range or nonsense index', () => {
    // promptIndex is clamped upstream when the pool shrinks (GOO-318); this must not
    // return NaN and strand the pager if it ever arrives unclamped.
    expect(nextPromptIndex(-5, 3)).toBe(1);
    expect(nextPromptIndex(Number.NaN, 3)).toBe(1);
    expect(nextPromptIndex(9, 3)).toBe(1);
  });
});

describe('shouldAutoRotate', () => {
  const input = (over: Partial<Parameters<typeof shouldAutoRotate>[0]> = {}) => ({
    count: 3,
    hasInteracted: false,
    reduceMotion: false,
    ...over,
  });

  it('rotates an untouched pager with something to rotate to', () => {
    expect(shouldAutoRotate(input())).toBe(true);
  });

  it('STOPS once the user has swiped, and this is about correctness not manners', () => {
    // The mic records options[index]. A rotation landing between reading a prompt and
    // tapping record would file the user's words against a prompt they never chose.
    expect(shouldAutoRotate(input({ hasInteracted: true }))).toBe(false);
  });

  it('does not resume after interaction even with several prompts', () => {
    expect(shouldAutoRotate(input({ hasInteracted: true, count: 10 }))).toBe(false);
  });

  it('honours reduce motion, since this is motion nobody asked for', () => {
    expect(shouldAutoRotate(input({ reduceMotion: true }))).toBe(false);
  });

  it('does not rotate a single prompt at itself', () => {
    expect(shouldAutoRotate(input({ count: 1 }))).toBe(false);
    expect(shouldAutoRotate(input({ count: 0 }))).toBe(false);
  });
});

describe('PROMPT_ROTATE_MS', () => {
  it('is long enough to read and think, not advertising speed', () => {
    // These prompts invite reflection; a carousel that flicks would rush the one moment
    // the screen is asking the user to slow down.
    expect(PROMPT_ROTATE_MS).toBeGreaterThanOrEqual(5000);
    expect(PROMPT_ROTATE_MS).toBeLessThanOrEqual(15000);
  });
});

describe('promptOptionKey (GOO-379)', () => {
  it('keys a server prompt by its row id, so a shifting pool does not remount it', () => {
    expect(promptOptionKey({ id: 'pr1' }, 3)).toBe('pr1');
  });

  it('keys the two local options apart — both carry a null id', () => {
    // The first-session lead and the daily fallback are both locally generated. Under the
    // old `id ?? 'fallback'` they collided, and React silently gave one page the other's
    // mounted state.
    const lead = promptOptionKey({ id: null }, 0);
    const fallback = promptOptionKey({ id: null }, 2);
    expect(lead).not.toBe(fallback);
  });
});

describe('canDismissPrompt (GOO-392)', () => {
  it('offers the menu for a server-backed prompt when a handler is wired', () => {
    expect(canDismissPrompt({ id: 'p1' }, true)).toBe(true);
  });

  // The card mixes server prompts with locally-generated fallbacks that have no row to
  // retire. This asymmetry is why the affordance is a menu and not a gesture: a menu can
  // be absent, a gesture can only silently do nothing, which reads as broken.
  it('hides it for a local fallback prompt with no server row', () => {
    expect(canDismissPrompt({ id: null }, true)).toBe(false);
  });

  it('hides it when the host wired no handler, rather than showing a dead control', () => {
    expect(canDismissPrompt({ id: 'p1' }, false)).toBe(false);
  });

  it('tolerates an empty option list', () => {
    expect(canDismissPrompt(undefined, true)).toBe(false);
  });
});
