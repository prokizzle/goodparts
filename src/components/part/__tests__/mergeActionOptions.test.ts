import type { ServerPrompt } from '../../../supabase/journal';
import {
  DISMISS_FAILED,
  PART_MERGE_FAILED,
  PERSON_MERGE_FAILED,
  mergeFailureText,
  partMergeActionOptions,
  personMergeActionOptions,
} from '../mergeActionOptions';
import { offerMergeUndo } from '../mergeUndo';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';

jest.mock('../mergeUndo', () => ({ offerMergeUndo: jest.fn().mockResolvedValue(true) }));

const prompt = (payload: ServerPrompt['payload']): ServerPrompt => ({
  id: 'dp1',
  type: 'disambiguate',
  text: '',
  targetKind: 'part',
  targetId: 'a',
  targetId2: 'b',
  payload,
  priority: 4,
});
const primary = { id: 'a', name: 'Fixer' };
const secondary = { id: 'b', name: 'The Protector' };

beforeEach(() => jest.clearAllMocks());

describe('partMergeActionOptions', () => {
  const deps = () => ({
    mergeParts: jest.fn().mockResolvedValue(undefined),
    getUndoableMerge: jest.fn(),
    undoMerge: jest.fn(),
    report: jest.fn(),
  });

  it('merges under the suggested name, confirming with both names', async () => {
    const d = deps();
    const o = partMergeActionOptions({ prompt: prompt({ suggestedName: ' Guardian ' }), primary, secondary }, d);
    expect(o.promptId).toBe('dp1');
    expect(o.confirmTitle).toBe('Merge parts?');
    expect(o.confirmMessage).toBe('Keep “Guardian” and move every entry from “Fixer” and “The Protector” onto it.');
    await o.merge('u1');
    expect(d.mergeParts).toHaveBeenCalledWith('a', 'b', 'Guardian', 'u1');
  });

  it('falls back to the primary’s name without a suggestion, and offers Undo after a merge', async () => {
    const d = deps();
    const o = partMergeActionOptions({ prompt: prompt(null), primary, secondary }, d);
    await o.merge(null);
    expect(d.mergeParts).toHaveBeenCalledWith('a', 'b', 'Fixer', null);
    // Whether the Undo alert showed: it says "Parts merged", so the hook skips its own announcement.
    await expect(o.afterMerge()).resolves.toBe(true);
    expect(offerMergeUndo).toHaveBeenCalledWith('a', { getUndoableMerge: d.getUndoableMerge, undoMerge: d.undoMerge });
  });

  it('reports failures through the injected reporter and says which kind failed', () => {
    const d = deps();
    const o = partMergeActionOptions({ prompt: prompt(null), primary, secondary }, d);
    const e = new Error('x');
    o.reportMergeFailure(e);
    o.reportDismissFailure(e);
    expect(d.report).toHaveBeenCalledTimes(2);
    expect(mergeFailureText(o, e)).toBe(PART_MERGE_FAILED);
    expect(o.dismissFailedMessage).toBe(DISMISS_FAILED);
    expect(o.dismissedAnnouncement).toBe('Kept separate');
  });

  it('explains a name collision instead of inviting a retry that cannot succeed', () => {
    const o = partMergeActionOptions({ prompt: prompt({ suggestedName: 'Guardian' }), primary, secondary }, deps());
    expect(mergeFailureText(o, new Error('merged_name_collision [code=P0001]'))).toBe(
      'Another part already uses “Guardian”. Rename one of them in Settings, then merge.',
    );
    expect(mergeFailureText(o, 'merged_name_collision')).toBe(PART_MERGE_FAILED);
  });
});

describe('a merge refused for the collection grant (GOO-918)', () => {
  it.each(['missing', 'unknown'] as const)('says nothing was sent (%s), not "try again"', (status) => {
    const o = partMergeActionOptions(
      { prompt: prompt(null), primary, secondary },
      { mergeParts: jest.fn(), getUndoableMerge: jest.fn(), undoMerge: jest.fn(), report: jest.fn() },
    );
    const refusal = new CollectionGrantRequiredError(status);
    expect(mergeFailureText(o, refusal)).toBe(refusal.message);
  });
});

describe('personMergeActionOptions', () => {
  it('folds the secondary into the primary and does nothing after', async () => {
    const mergePersons = jest.fn().mockResolvedValue(undefined);
    const report = jest.fn();
    const o = personMergeActionOptions(
      { prompt: prompt(null), primary: { id: 'm1', name: 'Teddy' }, secondary: { id: 'm2', name: 'Theodore' } },
      { mergePersons, report },
    );
    expect(o.confirmTitle).toBe('Merge these people?');
    expect(o.confirmMessage).toBe('Theodore will be folded into Teddy. This can’t be undone.');
    await o.merge('u1');
    expect(mergePersons).toHaveBeenCalledWith('m1', 'm2', 'u1');
    expect(o.afterMerge()).toBe(false);
    expect(mergeFailureText(o, new Error('x'))).toBe(PERSON_MERGE_FAILED);
    o.reportMergeFailure(1);
    o.reportDismissFailure(2);
    expect(report).toHaveBeenCalledTimes(2);
    // GOO-1063: the person card's dismissal is "Different people", and is announced as such.
    expect(o.dismissedAnnouncement).toBe('Marked as different people');
  });
});
