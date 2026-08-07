/**
 * Geometry and timing for the prompt pager (GOO-369).
 *
 * Two complaints, one surface. The pager was full-width `pagingEnabled`, so the
 * neighbouring prompts sat entirely off-screen and the only hint that more existed was a
 * row of 6px dots — which, in the report's words, "look like they could be a design
 * separator". And a user who never discovers the swipe sees one prompt forever.
 *
 * The fix is to stop relying on the dots to say "there is more": let the next prompt show
 * at the edge, and move the pager on its own so the card is visibly alive.
 *
 * Lives in a `.ts` because `collectCoverageFrom` holds `src/**\/*.ts` at 100% and excludes
 * `.tsx` entirely — the rules about when the card may move itself are exactly the kind of
 * thing that must not sit untested inside a component.
 */

/**
 * How much of the neighbouring prompt shows at each edge.
 *
 * The point is discoverability, not decoration: a sliver of a second card is a far
 * stronger affordance than a dot, because it is the content itself, cut off. Small enough
 * that the selected prompt still reads as the subject.
 */
export const PROMPT_PEEK = 22;

/** Below this, peeking would leave too little room for the prompt itself. */
const MIN_PAGE_WIDTH = 160;

export interface PagerMetrics {
  /** Width of one prompt page, and the snap interval. */
  pageWidth: number;
  /** Horizontal padding on the scroll content, which is what creates the peek. */
  peek: number;
}

/**
 * Resolve the pager's geometry from its container width.
 *
 * `pageWidth` doubles as the snap interval and as the multiplier for `scrollTo`, so it is
 * returned rather than recomputed at each call site — three copies of `width - 2 * peek`
 * would be three chances to drift, and a mismatch shows up as a pager that snaps to
 * positions the dots disagree with.
 *
 * On a container too narrow to peek, the peek collapses to 0 and the pager degrades to
 * exactly the old full-width behaviour rather than producing a negative page width.
 */
export function pagerMetrics(containerWidth: number): PagerMetrics {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return { pageWidth: 0, peek: 0 };
  }
  const peeked = containerWidth - PROMPT_PEEK * 2;
  if (peeked < MIN_PAGE_WIDTH) return { pageWidth: containerWidth, peek: 0 };
  return { pageWidth: peeked, peek: PROMPT_PEEK };
}

/**
 * How long a prompt stays before the pager advances itself.
 *
 * Long enough to read a sentence and think about it — the prompts are invitations to
 * reflect, and a carousel that moves at advertising speed would rush the one moment the
 * screen is asking the user to slow down.
 */
export const PROMPT_ROTATE_MS = 7000;

/** The next prompt, wrapping at the end. */
export function nextPromptIndex(current: number, count: number): number {
  if (count <= 0) return 0;
  const safe = Number.isFinite(current) && current >= 0 ? Math.floor(current) : 0;
  return (safe + 1) % count;
}

export interface AutoRotateInput {
  count: number;
  /** True once the user has swiped the pager themselves. */
  hasInteracted: boolean;
  /** The OS "reduce motion" setting. */
  reduceMotion: boolean;
}

/**
 * Whether the pager may advance on its own.
 *
 * **It stops permanently at the user's first swipe, and never resumes.** That is the
 * load-bearing rule here, and it is about correctness rather than manners: the mic records
 * `options[index]`, so a rotation landing between the moment someone reads a prompt and
 * the moment they tap record would file their words against a prompt they never chose.
 * Once they have picked, the choice is theirs and the card holds still.
 *
 * Reduce motion is honoured because this is motion the user did not ask for. Someone who
 * has asked the system to stop animating things has answered this question already.
 *
 * A single prompt has nothing to rotate to, and rotating a one-item pager would flash the
 * same card at itself.
 */
export function shouldAutoRotate({ count, hasInteracted, reduceMotion }: AutoRotateInput): boolean {
  if (hasInteracted || reduceMotion) return false;
  return count > 1;
}
