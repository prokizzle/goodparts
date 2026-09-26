import { visitSaveCanRetry, type VisitSaveRefusal } from '../../visit/visitErrors';
import { SELF_FINDING_COPY } from '../selfFindingCopy';
import { SELF_FINDING_FOOTER_COPY, selfFindingFooter } from '../selfFindingPhase';

// GOO-706: the practice saves through the part Visit's states, in its own words.

const REFUSALS: VisitSaveRefusal[] = ['withdrawn', 'account_changed', 'part_gone', 'clock', 'rejected', 'retry'];

it('offers Save while drafting, with nothing locked', () => {
  expect(selfFindingFooter({ kind: 'draft' }, false)).toEqual({
    showSave: true,
    saveLabel: SELF_FINDING_COPY.save,
    saveDisabled: false,
    busy: false,
    inputsLocked: false,
    message: null,
    showBackToPart: false,
  });
});

it('is busy while saving, and locks what was sent', () => {
  expect(selfFindingFooter({ kind: 'saving' }, true)).toMatchObject({
    saveLabel: SELF_FINDING_COPY.saving,
    saveDisabled: true,
    busy: true,
    inputsLocked: true,
  });
});

it('hides Save once saved', () => {
  expect(selfFindingFooter({ kind: 'saved', visitId: 's1' }, true)).toMatchObject({ showSave: false });
});

it.each(REFUSALS)('says why a %s refusal failed, in the practice’s words', (refusal) => {
  const footer = selfFindingFooter({ kind: 'failed', refusal }, true);
  expect(footer.message).toBe(SELF_FINDING_FOOTER_COPY.failed[refusal]);
  expect(Object.values(SELF_FINDING_COPY)).toContain(footer.message);
  expect(footer.saveLabel).toBe(visitSaveCanRetry(refusal) ? SELF_FINDING_COPY.tryAgain : SELF_FINDING_COPY.save);
  expect(footer.showBackToPart).toBe(!visitSaveCanRetry(refusal));
});
