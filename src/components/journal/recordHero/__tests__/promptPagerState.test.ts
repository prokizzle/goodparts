import {
  nextPromptIndex,
  pagerMetrics,
  PROMPT_PEEK,
  PROMPT_ROTATE_MS,
  shouldAutoRotate,
} from '../promptPagerState';

describe('pagerMetrics', () => {
  it('leaves a sliver of the neighbouring prompt at each edge', () => {
    // The affordance the dots could not carry: content, cut off, is unmistakably "more".
    const { pageWidth, peek } = pagerMetrics(360);
    expect(peek).toBe(PROMPT_PEEK);
    expect(pageWidth).toBe(360 - PROMPT_PEEK * 2);
  });

  it('returns a page width that is also the snap interval', () => {
    // Same number drives snapToInterval, the page style and scrollTo. Three copies of the
    // arithmetic would be three chances for the pager to snap where the dots disagree.
    const { pageWidth } = pagerMetrics(390);
    expect(pageWidth).toBeGreaterThan(0);
    expect(pagerMetrics(390).pageWidth).toBe(pageWidth);
  });

  it('degrades to full-width rather than going negative on a narrow container', () => {
    const { pageWidth, peek } = pagerMetrics(120);
    expect(peek).toBe(0);
    expect(pageWidth).toBe(120);
  });

  it('survives the zero width of a first paint before layout', () => {
    expect(pagerMetrics(0)).toEqual({ pageWidth: 0, peek: 0 });
    expect(pagerMetrics(Number.NaN)).toEqual({ pageWidth: 0, peek: 0 });
    expect(pagerMetrics(-40)).toEqual({ pageWidth: 0, peek: 0 });
  });

  it('never produces a page wider than its container', () => {
    for (const w of [100, 200, 360, 430, 1024]) {
      expect(pagerMetrics(w).pageWidth).toBeLessThanOrEqual(w);
    }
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
