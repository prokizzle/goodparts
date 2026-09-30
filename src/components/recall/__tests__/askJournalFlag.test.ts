import { ASK_JOURNAL_ENABLED } from '../askJournalFlag';

// GOO-788: recall-answer is deployed by hand, so the flag only turned on once it was live in prod.
// Turning it off again (if the function is withdrawn) updates this test.
describe('ASK_JOURNAL_ENABLED', () => {
  it('is on now that recall-answer is deployed', () => {
    expect(ASK_JOURNAL_ENABLED).toBe(true);
  });
});
