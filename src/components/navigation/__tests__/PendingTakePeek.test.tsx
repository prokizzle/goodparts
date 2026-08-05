import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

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

function render(content: ReturnType<typeof pendingPeekContent>, handlers: {
  onRetry?: jest.Mock;
  onDiscard?: jest.Mock;
} = {}) {
  const onRetry = handlers.onRetry ?? jest.fn();
  const onDiscard = handlers.onDiscard ?? jest.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <PendingTakePeek content={content} onRetry={onRetry} onDiscard={onDiscard} />,
    );
  });
  return { tree, onRetry, onDiscard };
}

const buttonWithLabel = (tree: TestRenderer.ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];

describe('PendingTakePeek', () => {
  it('offers no controls while a take is transcribing', () => {
    const { tree } = render(pendingPeekContent(take(), 0));
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Retry transcription')).toHaveLength(0);
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Discard recording')).toHaveLength(0);
  });

  it('retries the failed take by jobId — the path back that must survive the card', () => {
    const content = pendingPeekContent(take({ jobId: 'failed-9', status: 'failed' }), 0);
    const { tree, onRetry } = render(content);
    act(() => {
      buttonWithLabel(tree, 'Retry transcription').props.onPress();
    });
    expect(onRetry).toHaveBeenCalledWith('failed-9');
  });

  it('discards the failed take by jobId, so the audio is never orphaned', () => {
    const content = pendingPeekContent(take({ jobId: 'failed-9', status: 'failed' }), 0);
    const { tree, onDiscard } = render(content);
    act(() => {
      buttonWithLabel(tree, 'Discard recording').props.onPress();
    });
    expect(onDiscard).toHaveBeenCalledWith('failed-9');
  });
});
