/**
 * Chrome for the inline collection note beside a gated action (GOO-918). Not inside any ledger
 * hash: the note offers the collection switch (ConsentToggleRow), whose "Learn more" opens the
 * signed text.
 */
export const COLLECTION_NOTE_COPY = {
  /** Beside typed text, a name or a question that was not sent. */
  missing: 'Nothing leaves your phone until you turn this on. What you wrote stays here.',
  /** On a recording parked on the device. */
  missingRecording: 'Your recording is saved on this phone. Turn this on to transcribe it and add it to your journal.',
  unknown: 'We couldn’t check your privacy settings, so nothing was sent. Try again when you’re online.',
  retry: 'Try again',
  grantFailed: 'Couldn’t turn this on. Please try again.',
} as const;
