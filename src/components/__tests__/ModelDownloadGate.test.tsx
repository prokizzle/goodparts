import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { ModelDownloadGate } from '../ModelDownloadGate';
import { isWhisperModelDownloaded } from '../../services/recording';
import { useWhisperModelPreparation } from '../../hooks/useWhisperModelPreparation';
import { WhisperModelLoadingScreen } from '../WhisperModelLoadingScreen';

jest.mock('../../services/recording', () => ({
  isWhisperModelDownloaded: jest.fn(),
}));

jest.mock('../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: jest.fn(),
}));

jest.mock('../../theme/ThemeContext', () => ({
  useTheme: () => ({ colors: { background: '#f4f1ec' } }),
}));

// Replace the loading screen with a marker so we can assert on its props
// without pulling in its native-leaning subtree.
jest.mock('../WhisperModelLoadingScreen', () => ({
  WhisperModelLoadingScreen: jest.fn(() => null),
}));

const mockIsDownloaded = isWhisperModelDownloaded as jest.MockedFunction<
  typeof isWhisperModelDownloaded
>;
const mockUsePrep = useWhisperModelPreparation as jest.MockedFunction<
  typeof useWhisperModelPreparation
>;
const MockLoadingScreen = WhisperModelLoadingScreen as unknown as jest.Mock;

const retry = jest.fn();

function setPrepState(state: Record<string, unknown>) {
  mockUsePrep.mockReturnValue({ state: state as never, retry });
}

function Child() {
  return <Text>app-content</Text>;
}

async function renderGate() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <ModelDownloadGate>
        <Child />
      </ModelDownloadGate>,
    );
  });
  return renderer;
}

function hasChild(renderer: TestRenderer.ReactTestRenderer): boolean {
  return renderer.root.findAllByType(Child).length > 0;
}

beforeEach(() => {
  jest.clearAllMocks();
  setPrepState({ phase: 'idle', progress: 0 });
});

describe('ModelDownloadGate', () => {
  describe('needs setup (model not downloaded)', () => {
    beforeEach(() => {
      mockIsDownloaded.mockResolvedValue(false);
    });

    it('shows the loading screen and hides children', async () => {
      setPrepState({ phase: 'downloading', progress: 0.42 });

      const renderer = await renderGate();

      expect(MockLoadingScreen).toHaveBeenCalled();
      expect(hasChild(renderer)).toBe(false);
    });

    it('forwards download progress, error, and retry to the loading screen', async () => {
      setPrepState({ phase: 'downloading', progress: 0.42, error: undefined });

      await renderGate();

      const props = MockLoadingScreen.mock.calls.at(-1)![0];
      expect(props.phase).toBe('downloading');
      expect(props.progress).toBe(0.42);
      expect(props.onRetry).toBe(retry);
    });

    it('maps the transient idle phase to "checking" so the cover never blinks', async () => {
      setPrepState({ phase: 'idle', progress: 0 });

      await renderGate();

      const props = MockLoadingScreen.mock.calls.at(-1)![0];
      expect(props.phase).toBe('checking');
    });

    it('enables the preparation hook', async () => {
      await renderGate();

      expect(mockUsePrep).toHaveBeenLastCalledWith(true);
    });
  });

  describe('already ready (model downloaded)', () => {
    beforeEach(() => {
      mockIsDownloaded.mockResolvedValue(true);
    });

    it('renders children and never shows the loading screen', async () => {
      const renderer = await renderGate();

      expect(hasChild(renderer)).toBe(true);
      expect(MockLoadingScreen).not.toHaveBeenCalled();
    });

    it('does not enable the preparation hook', async () => {
      await renderGate();

      expect(mockUsePrep).toHaveBeenLastCalledWith(false);
    });
  });

  describe('setup finished while mounted (prep reaches ready)', () => {
    it('renders children even though setup was originally needed', async () => {
      mockIsDownloaded.mockResolvedValue(false);
      setPrepState({ phase: 'ready', progress: 1 });

      const renderer = await renderGate();

      expect(hasChild(renderer)).toBe(true);
      expect(MockLoadingScreen).not.toHaveBeenCalled();
    });
  });

  describe('cache check fails', () => {
    it('lets the user through rather than trapping them behind the cover', async () => {
      mockIsDownloaded.mockRejectedValue(new Error('cache unreadable'));

      const renderer = await renderGate();

      expect(hasChild(renderer)).toBe(true);
      expect(MockLoadingScreen).not.toHaveBeenCalled();
      expect(mockUsePrep).toHaveBeenLastCalledWith(false);
    });
  });
});
