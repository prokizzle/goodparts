import { ACCOUNT_EXPORT_INCLUDES, accountExportFailureCopy, EXPORT_WRITE_FAILED } from '../accountExportCopy';

describe('accountExportCopy', () => {
  it('names what the server export carries, the other apps on the account included', () => {
    expect(ACCOUNT_EXPORT_INCLUDES).toEqual(expect.arrayContaining([
      'Entries and transcripts',
      'Privacy requests, consent choices and security notices',
      'Account and subscription status',
      'BecomingOne and Simple Rituals history',
    ]));
  });

  it('does not list Shanks Awareness, whose practice data never reaches the server (SAT-135)', () => {
    expect(ACCOUNT_EXPORT_INCLUDES.join(' ')).not.toMatch(/Shanks/);
  });

  it.each([
    ['unavailable', /isn’t available yet/],
    ['session_changed', /account changed/],
    ['no_session', /isn’t connected to your account/],
    ['failed', /could not download your data/],
  ] as const)('gives %s its own message', (failure, pattern) => {
    expect(accountExportFailureCopy(failure)).toMatch(pattern);
  });

  it('keeps the file-write failure separate from a download failure', () => {
    expect(EXPORT_WRITE_FAILED).toMatch(/could not create the export file/);
  });
});
