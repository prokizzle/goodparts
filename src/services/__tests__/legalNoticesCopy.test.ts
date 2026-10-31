import { LEGAL_NOTICES_DISCLOSURE_TEXT } from '../legalNoticesDisclosure';
import { legalNoticesSavedLine } from '../legalNoticesCopy';
import { PRIVACY_EMAIL } from '../privacyRequestCopy';

describe('the Legal notices screen copy (GOO-914)', () => {
  it('names the saved address', () => {
    expect(legalNoticesSavedLine('sam@test.dev')).toBe('Legal notices go to sam@test.dev.');
  });

  it('offers paper at the privacy address the rest of the app gives', () => {
    expect(LEGAL_NOTICES_DISCLOSURE_TEXT).toContain(`by writing to ${PRIVACY_EMAIL}.`);
  });
});
