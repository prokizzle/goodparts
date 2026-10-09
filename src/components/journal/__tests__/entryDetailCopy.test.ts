import { ENTRY_DETAIL_COPY, ENTRY_LOAD_ERROR_REVIEWED, entryLoadErrorMessage } from '../entryDetailCopy';

// GOO-1047: a failed read by id says it could not load. Nick reviewed the sentence on 2026-10-09;
// unreviewed, it falls back to the wording the screen already had, beside Retry.
it('says it could not load, now that the sentence is reviewed', () => {
  expect(ENTRY_LOAD_ERROR_REVIEWED).toBe(true);
  expect(entryLoadErrorMessage()).toBe('Couldn’t load this entry. Check your connection.');
  expect(entryLoadErrorMessage(false)).toBe(ENTRY_DETAIL_COPY.notFoundBody);
});
