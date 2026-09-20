import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { PendingTakePeek } from '../PendingTakePeek';
import { pendingPeekContent } from '../peekSurfaceState';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';

jest.mock('../../../theme/ThemeContext', () => ({
  useTheme: () => ({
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
    onConsent?: jest.Mock;
    onDiscard?: jest.Mock;
    onDismiss?: jest.Mock;
  } = {},
) {
  const onDismiss = handlers.onDismiss ?? jest.fn();
  const onRetry = handlers.onRetry ?? jest.fn();
  const onDiscard = handlers.onDiscard ?? jest.fn();
  const onConsent = handlers.onConsent ?? jest.fn();
  await render(<PendingTakePeek onDismiss={onDismiss} onConsent={onConsent} content={content} onRetry={onRetry} onDiscard={onDiscard} />);
  return { onRetry, onDiscard, onConsent, onDismiss };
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


it('opens consent for a saved take without retrying it', async () => {
  const { onConsent, onRetry } = await renderPeek(pendingPeekContent(take({ status: 'consent' }), 0));
  await fireEvent.press(screen.getByLabelText('Review cloud transcription'));
  expect(onConsent).toHaveBeenCalledTimes(1);
  expect(onRetry).not.toHaveBeenCalled();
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
