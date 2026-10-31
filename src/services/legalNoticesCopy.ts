/**
 * The Legal notices screen's own words (GOO-914), apart from the disclosure the person agrees to,
 * which is legalNoticesDisclosure.ts and is hashed. goodparts-web's help article quotes these.
 */

export const LEGAL_NOTICES_ROW_LABEL = 'Legal notices';
export const LEGAL_NOTICES_ROW_NOT_SET = 'Not set';
export const LEGAL_NOTICES_TITLE = 'Where to send legal notices';
export const LEGAL_NOTICES_INTRO =
  'If something ever goes wrong with your data, like a security breach, we’re required to tell you. ' +
  'Choose an email address and we’ll send those notices there, as well as showing them in the app.';
export const LEGAL_NOTICES_FIELD_LABEL = 'Email for legal notices';
export const LEGAL_NOTICES_SAVE = 'Save and agree';
export const LEGAL_NOTICES_TURN_OFF = 'Turn off';

export function legalNoticesSavedLine(email: string): string {
  return `Legal notices go to ${email}.`;
}

// The failure lines the other Settings controls already use.
export const LEGAL_NOTICES_LOAD_FAILED =
  'We couldn’t load your account controls. Connect to the internet and try again.';
export const LEGAL_NOTICES_SAVE_FAILED = 'Couldn’t save this setting. Please try again.';
