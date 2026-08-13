/**
 * Geometry and timing for the prompt pager (GOO-369).
 *
 * Two complaints, one surface. The pager was full-width `pagingEnabled`, so the
 * neighbouring prompts sat entirely off-screen and the only hint that more existed was a
 * row of 6px dots — which, in the report's words, "look like they could be a design
 * separator". And a user who never discovers the swipe sees one prompt forever.
 *
 * The first fix let a sliver of the next prompt show at each edge. That worked as an
 * affordance and read badly as a card: a prompt is a sentence, and half a sentence
 * clipped at the margin invites you to read it, which is the opposite of what a
 * peeking neighbour is for. Chevrons say the same thing without competing for
 * attention — and unlike a peek they say WHICH directions actually go anywhere, and
 * can be tapped by someone who never guesses that the card swipes.
 *
 * Lives in a `.ts` because `collectCoverageFrom` holds `src/**\/*.ts` at 100% and excludes
 * `.tsx` entirely — the rules about when the card may move itself are exactly the kind of
 * thing that must not sit untested inside a component.
 */

/**
 * Horizontal space reserved at each edge of a page for a chevron.
 *
 * Reserved on BOTH sides at ALL times, including where no chevron is drawn. The chevrons
 * come and go as you reach either end, and a page whose text width depended on that would
 * re-wrap the prompt underneath the reader mid-swipe. A fixed gutter costs a few points of
 * line length and buys a headline that never reflows.
 *
 * Sized to clear `HitTarget` (44) once the chevron's own touch area is centred in it,
 * without pushing the text so far in that a long prompt turns into a column.
 */
export const CHEVRON_GUTTER = 34;

/** Below this, the gutters would eat more of the line than the prompt can spare. */
const MIN_TEXT_WIDTH = 180;

export interface PagerMetrics {
  /** Width of one prompt page, and the snap interval. */
  pageWidth: number;
  /** Inset applied inside each page, holding the chevrons clear of the text. */
  gutter: number;
}

/**
 * Resolve the pager's geometry from its container width.
 *
 * `pageWidth` is the full container width — the pages no longer peek, so the page, the
 * snap interval and the `scrollTo` multiplier are all just the container. It is still
 * returned rather than read from `width` at each call site so the three uses cannot drift
 * apart; a mismatch there shows up as a pager that snaps where the dots disagree.
 *
 * On a container too narrow to spare the gutters, they collapse to 0 and the chevrons
 * overlay the text rather than squeezing it into a column. That is the better failure:
 * the chevrons are translucent-edged and small, and an unreadable prompt is worse than a
 * slightly crowded one.
 */
export function pagerMetrics(containerWidth: number): PagerMetrics {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return { pageWidth: 0, gutter: 0 };
  }
  const inset = containerWidth - CHEVRON_GUTTER * 2;
  if (inset < MIN_TEXT_WIDTH) return { pageWidth: containerWidth, gutter: 0 };
  return { pageWidth: containerWidth, gutter: CHEVRON_GUTTER };
}

export interface ChevronVisibility {
  left: boolean;
  right: boolean;
}

/**
 * Which chevrons to draw.
 *
 * Bounded, not wrapping, and deliberately out of step with `nextPromptIndex` — which does
 * wrap, because the auto-rotation has to keep going somewhere. A chevron is a claim about
 * the scroll view, and the scroll view genuinely stops at both ends. Drawing a left
 * chevron on the first prompt would promise a movement that cannot happen, and the tap
 * would either do nothing or teleport to the far end; both are worse than an absent
 * control.
 */
export function chevronVisibility(index: number, count: number): ChevronVisibility {
  if (!Number.isFinite(index) || count <= 1) return { left: false, right: false };
  const safe = Math.min(Math.max(Math.floor(index), 0), count - 1);
  return { left: safe > 0, right: safe < count - 1 };
}

/**
 * Where a chevron tap lands. Clamps rather than wraps, matching `chevronVisibility` — a
 * tap can only be made on a chevron that is drawn, so the clamp is belt-and-braces against
 * a tap racing a pool that shrank underneath it (GOO-318).
 */
export function stepPromptIndex(current: number, count: number, delta: number): number {
  if (count <= 0) return 0;
  const safe = Number.isFinite(current) && current >= 0 ? Math.floor(current) : 0;
  return Math.min(Math.max(safe + delta, 0), count - 1);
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

/**
 * React key for one prompt page (and its dot).
 *
 * Not the option's id alone. A locally-generated option has a null id, and as of GOO-379
 * there can be TWO of them on the card at once — the first-session prompt built on-device
 * and the daily fallback — so the previous `opt.id ?? 'fallback'` handed React two siblings
 * with the same key. That does not throw; it quietly reuses one page's mounted state for
 * the other, which on a pager means the scroll position and the measured width of one
 * prompt applied to a different prompt.
 *
 * The index disambiguates, and ONLY for the local ones: a server prompt keeps an identity
 * tied to its row, so the pool retiring a prompt around it re-uses its page rather than
 * remounting every page after the hole.
 */
export function promptOptionKey(option: { id: string | null }, index: number): string {
  return option.id ?? `local:${index}`;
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

/**
 * Whether the prompt card offers a "stop asking this" menu (GOO-392).
 *
 * Two conditions, and both matter for a different reason. The prompt must be SERVER-backed:
 * the card also offers locally-generated fallback prompts with a null id, and there is no
 * row to retire for those — that asymmetry is the reason this is a menu at all rather than
 * a gesture, since a menu can be absent while a gesture can only silently no-op. And the
 * host must actually supply a handler, so a screen that renders the card without wiring
 * dismissal does not show a control that does nothing.
 *
 * Lives here rather than inline in the component because `collectCoverageFrom` is
 * `src/**\/*.ts` — a condition left in the .tsx is a condition no test can fail on, and a
 * control that renders when it should not is precisely the class of bug that reaches a
 * device.
 */
export function canDismissPrompt(
  selected: { id: string | null } | undefined,
  hasDismissHandler: boolean,
): boolean {
  return hasDismissHandler && selected?.id != null;
}
