/**
 * The options every merge surface hands to useMergeCandidateActions (GOO-941): the Home and
 * Mentions banners, the "Needs you" inbox and Settings > Parts. Built here, once, so the
 * confirm copy, merged name and failure handling cannot drift between surfaces acting on the
 * same prompt.
 */
import type { MergeCandidate } from './mergeCandidates';
import { mergeCandidateName } from './mergeCandidates';
import { offerMergeUndo, type MergeUndoDeps } from './mergeUndo';
import { isCollectionGrantRequired } from '../../services/collectionGrant';
import { actionDoneAnnouncement } from '../activity/needsYou/needsYouCopy';

export interface MergeCandidateActionsOptions {
  promptId: string;
  confirmTitle: string;
  confirmMessage: string;
  merge: (expectedUid: string | null) => Promise<void>;
  /** Runs after a successful merge; resolves true when it told the user itself (the Undo alert). */
  afterMerge: () => boolean | Promise<boolean>;
  /** A fixed message, or one chosen from the failure. */
  mergeFailedMessage: string | ((error: unknown) => string);
  dismissFailedMessage: string;
  /** Read by a screen reader once the dismissal is saved: the card that acted unmounts. */
  dismissedAnnouncement: string;
  reportMergeFailure: (error: unknown) => void;
  reportDismissFailure: (error: unknown) => void;
}

export const PART_MERGE_FAILED = 'We couldn’t merge these parts. Please try again.';
export const PERSON_MERGE_FAILED = 'We couldn’t merge these people. Please try again.';
export const DISMISS_FAILED = 'We couldn’t save that. Please try again.';

type Named = { id: string; name: string };

/** The inline message for a failed merge. */
export function mergeFailureText(options: Pick<MergeCandidateActionsOptions, 'mergeFailedMessage'>, error: unknown): string {
  const m = options.mergeFailedMessage;
  return typeof m === 'function' ? m(error) : m;
}

/** merge_parts refuses a merged name another part already holds; retrying cannot fix that. */
const isNameCollision = (error: unknown) => error instanceof Error && error.message.includes('merged_name_collision');

export function partMergeActionOptions<P extends Named>(
  candidate: MergeCandidate<P>,
  deps: MergeUndoDeps & {
    mergeParts: (primaryId: string, secondaryId: string, name: string, expectedUid: string | null) => Promise<void>;
    report: (error: unknown) => void;
  },
): MergeCandidateActionsOptions {
  const name = mergeCandidateName(candidate);
  const { primary, secondary } = candidate;
  return {
    promptId: candidate.prompt.id,
    confirmTitle: 'Merge parts?',
    confirmMessage: `Keep “${name}” and move every entry from “${primary.name}” and “${secondary.name}” onto it.`,
    merge: (expectedUid) => deps.mergeParts(primary.id, secondary.id, name, expectedUid),
    afterMerge: () => offerMergeUndo(primary.id, { getUndoableMerge: deps.getUndoableMerge, undoMerge: deps.undoMerge }),
    // A named merge refused for the collection grant (GOO-918) sent nothing; its message says so,
    // and the surface shows the switch beside it.
    mergeFailedMessage: (error) =>
      isCollectionGrantRequired(error)
        ? error.message
        : isNameCollision(error)
        ? `Another part already uses “${name}”. Rename one of them in Settings, then merge.`
        : PART_MERGE_FAILED,
    dismissFailedMessage: DISMISS_FAILED,
    dismissedAnnouncement: actionDoneAnnouncement('dismissSeparate'),
    reportMergeFailure: deps.report,
    reportDismissFailure: deps.report,
  };
}

export function personMergeActionOptions<M extends Named>(
  candidate: MergeCandidate<M>,
  deps: {
    mergePersons: (primaryId: string, secondaryId: string, expectedUid: string | null) => Promise<void>;
    report: (error: unknown) => void;
  },
): MergeCandidateActionsOptions {
  const { primary, secondary } = candidate;
  return {
    promptId: candidate.prompt.id,
    confirmTitle: 'Merge these people?',
    // merge_persons keeps the primary's name; there is no manual person merge screen.
    confirmMessage: `${secondary.name} will be folded into ${primary.name}. This can’t be undone.`,
    merge: (expectedUid) => deps.mergePersons(primary.id, secondary.id, expectedUid),
    afterMerge: () => false,
    mergeFailedMessage: PERSON_MERGE_FAILED,
    dismissFailedMessage: DISMISS_FAILED,
    dismissedAnnouncement: actionDoneAnnouncement('dismissDifferent'),
    reportMergeFailure: deps.report,
    reportDismissFailure: deps.report,
  };
}
