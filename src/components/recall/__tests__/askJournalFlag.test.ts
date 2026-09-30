import { ASK_JOURNAL_ENABLED } from '../askJournalFlag';

// GOO-788: the merge OTAs to installed builds at once, and the recall-answer function is deployed
// by hand. The flag stays off until it is; the follow-up that flips it updates this test.
describe('ASK_JOURNAL_ENABLED', () => {
  it('is off until recall-answer is deployed', () => {
    expect(ASK_JOURNAL_ENABLED).toBe(false);
  });
});
