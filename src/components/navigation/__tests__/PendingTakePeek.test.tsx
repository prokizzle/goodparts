import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { PendingTakePeek } from '../PendingTakePeek';
import { pendingPeekContent } from '../peekSurfaceState';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';

const mockConsentNote = jest.fn((_props: { missingMessage?: string }) => null);
jest.mock('../../consent/CollectionConsentNote', () => ({
  CollectionConsentNoteAuto: (props: { missingMessage?: string }) => {
    mockConsentNote(props);
    const { Text } = require('react-native');
    return <Text>collection note</Text>;
  },
}));

jest.mock('../../../theme/ThemeContext', () => ({
  useTheme: () => ({
    // The real themed scale: the component spreads its tokens (goodparts-v7i).
    type: jest.requireActual('../../../design-tokens/typography').makeTypography(jest.requireActual('../../../design-tokens/colors').Colors),
    colors: {
      surfaceCard: '#fff',
      hairline: '#eee',
      accent: '#c4956a',
      error: '#c45b4a',
      textPrimary: '#222',
      textSecondary: '#555',
      textOnPrimary: '#fff',
    },
  }),
}));

const take = (over: Partial<PendingTranscription> = {}): PendingTranscription => ({
  jobId: 'j1',
  durationSec: 12,
  promptId: null,
  createdAt: 1_000,
  status: 'transcribing',
  ...over,
});

// Named `renderPeek` rather than `render` so it does not shadow RTL's own `render`,
// which this helper calls. Note the `await`: RTL v14 made rendering async and moved
// every query onto `screen`, so queries are read off `screen` below rather than
// destructured from what `render` returns.
async function renderPeek(
  content: ReturnType<typeof pendingPeekContent>,
  handlers: {
    onRetry?: jest.Mock;
    onDiscard?: jest.Mock;
    onDismiss?: jest.Mock;
  } = {},
) {
  const onDismiss = handlers.onDismiss ?? jest.fn();
  const onRetry = handlers.onRetry ?? jest.fn();
  const onDiscard = handlers.onDiscard ?? jest.fn();
  await render(<PendingTakePeek onDismiss={onDismiss} content={content} onRetry={onRetry} onDiscard={onDiscard} />);
  return { onRetry, onDiscard, onDismiss };
}

describe('PendingTakePeek', () => {
  it('offers no controls while a take is transcribing', async () => {
    await renderPeek(pendingPeekContent(take(), 0));
    expect(screen.queryAllByLabelText('Retry transcription')).toHaveLength(0);
    expect(screen.queryAllByLabelText('Discard recording')).toHaveLength(0);
  });

  it('retries the failed take by jobId — the path back that must survive the card', async () => {
    const content = pendingPeekContent(take({ jobId: 'failed-9', status: 'failed' }), 0);
    const { onRetry } = await renderPeek(content);
    await fireEvent.press(screen.getByLabelText('Retry transcription'));
    expect(onRetry).toHaveBeenCalledWith('failed-9');
  });

  it('discards the failed take by jobId, so the audio is never orphaned', async () => {
    const content = pendingPeekContent(take({ jobId: 'failed-9', status: 'failed' }), 0);
    const { onDiscard } = await renderPeek(content);
    await fireEvent.press(screen.getByLabelText('Discard recording'));
    expect(onDiscard).toHaveBeenCalledWith('failed-9');
  });
});


// GOO-918: no modal. A take parked for want of the collection grant shows the inline note with
// the collection switch, worded for a recording, beside Discard; there is no consent button.
it('shows the inline collection note for a take waiting on consent, beside Discard', async () => {
  const { onRetry, onDiscard } = await renderPeek(pendingPeekContent(take({ jobId: 'w1', status: 'consent' }), 0));
  expect(screen.getByText('collection note')).toBeTruthy();
  expect(mockConsentNote).toHaveBeenCalledWith({ missingMessage: COLLECTION_NOTE_COPY.missingRecording });
  expect(screen.queryByLabelText('Review cloud transcription')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Discard recording'));
  expect(onDiscard).toHaveBeenCalledWith('w1');
  expect(onRetry).not.toHaveBeenCalled();
});

it('shows no collection note on any other take', async () => {
  await renderPeek(pendingPeekContent(take({ status: 'failed' }), 0));
  expect(screen.queryByText('collection note')).toBeNull();
});


it('offers only OK for a purged take and dismisses it without retry or discard', async () => {
  const { TRANSCRIPT_TOO_SHORT_MESSAGE } = require('../../../services/transcriptAdmission');
  const { onDismiss, onRetry, onDiscard } = await renderPeek(
    pendingPeekContent(take({ status: 'failed', error: TRANSCRIPT_TOO_SHORT_MESSAGE }), 0),
  );
  expect(screen.queryAllByLabelText('Retry transcription')).toHaveLength(0);
  expect(screen.queryAllByLabelText('Discard recording')).toHaveLength(0);
  await fireEvent.press(screen.getByLabelText('OK'));
  expect(onDismiss).toHaveBeenCalledWith('j1');
  expect(onRetry).not.toHaveBeenCalled();
  expect(onDiscard).not.toHaveBeenCalled();
});
