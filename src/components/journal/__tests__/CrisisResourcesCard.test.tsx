import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CrisisResourcesCard } from '../CrisisResourcesCard';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
import * as openExternalLinkModule from '../../../services/openExternalLink';

// `mock`-prefixed so jest's hoisted factory may close over it.
const mockOpen = jest.fn();
jest.mock('../../../services/crisisResourceLink', () => ({
  openCrisisResource: (url: string) => mockOpen(url),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const CRISIS = ['i dont want to be here anymore'];

beforeEach(() => {
  mockOpen.mockReset().mockResolvedValue('system');
});

describe('CrisisResourcesCard', () => {
  it('renders nothing for an ordinary entry', async () => {
    await render(<CrisisResourcesCard texts={['A quiet walk by the river.', null]} />);
    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
  });

  it('shows the heading as a header, the body, and one button per action', async () => {
    await render(<CrisisResourcesCard texts={CRISIS} />);
    expect(screen.getByRole('header', { name: CRISIS_RESOURCES.heading })).toBeTruthy();
    expect(screen.getByText(CRISIS_RESOURCES.body)).toBeTruthy();
    for (const action of CRISIS_RESOURCES.actions) {
      expect(screen.getByRole('button', { name: action.accessibilityLabel })).toBeTruthy();
    }
  });

  it.each(CRISIS_RESOURCES.actions.map((a) => [a.label, a] as const))(
    'opens %s through the silent opener',
    async (_label, action) => {
      await render(<CrisisResourcesCard texts={CRISIS} />);
      await fireEvent.press(screen.getByRole('button', { name: action.accessibilityLabel }));
      expect(mockOpen).toHaveBeenCalledWith(action.url);
    },
  );

  it('shows the plain-text fallback when a link fails, and clears it on the next tap', async () => {
    mockOpen.mockResolvedValueOnce('failed').mockReturnValueOnce(new Promise(() => {}));
    await render(<CrisisResourcesCard texts={CRISIS} />);

    await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[0].accessibilityLabel }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('alert')).toHaveTextContent(CRISIS_RESOURCES.fallback);

    await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[1].accessibilityLabel }));
    expect(screen.queryByText(CRISIS_RESOURCES.fallback)).toBeNull();
  });

  it('ignores a stale failure once a later tap has already succeeded', async () => {
    let resolveFirst: ((outcome: string) => void) | undefined;
    mockOpen
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce('system');
    await render(<CrisisResourcesCard texts={CRISIS} />);

    await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[0].accessibilityLabel }));
    await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[1].accessibilityLabel }));

    await act(async () => {
      resolveFirst?.('failed');
      await Promise.resolve();
    });

    expect(screen.queryByText(CRISIS_RESOURCES.fallback)).toBeNull();
  });

  it('writes nothing after the screen unmounts: the pending tap resolves superseded', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    // Wrap the real createLinkTaps so the outcome handed to the component's `.then` is
    // observable, instead of only inferring correctness from the absence of a React warning
    // (React 19 no-ops setState-after-unmount silently, so that alone could never fail here).
    const originalCreateLinkTaps = openExternalLinkModule.createLinkTaps;
    const outcomes: string[] = [];
    const spy = jest.spyOn(openExternalLinkModule, 'createLinkTaps').mockImplementation((open) => {
      const real = originalCreateLinkTaps(open);
      return {
        cancel: real.cancel,
        open: async (url: string) => {
          const outcome = await real.open(url);
          outcomes.push(outcome);
          return outcome;
        },
      };
    });

    let resolveTap: ((outcome: string) => void) | undefined;
    mockOpen.mockImplementationOnce(() => new Promise((resolve) => { resolveTap = resolve; }));
    const view = await render(<CrisisResourcesCard texts={CRISIS} />);

    await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[0].accessibilityLabel }));
    await act(async () => {
      view.unmount();
    });

    await act(async () => {
      resolveTap?.('failed');
      await Promise.resolve();
    });

    expect(outcomes).toEqual(['superseded']);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    spy.mockRestore();
  });
});
