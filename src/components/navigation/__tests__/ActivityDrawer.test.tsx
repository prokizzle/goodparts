import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { ActivityDrawer } from '../ActivityDrawer';
import type { PipelineJob } from '../../../data/pipeline';

jest.mock('../../activity/JobStatusCard', () => ({ JobStatusCard: () => null }));
jest.mock('../../../theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: { surfaceOverlay: '#fff', hairline: '#eee', accentText: '#80582f' },
  }),
}));

// A closed drawer is hidden from assistive tech, which RNTL v14 excludes by default.
const HIDDEN = { includeHiddenElements: true } as const;

const job = { id: 'j1', title: 'Morning entry', stageIndex: 0 } as unknown as PipelineJob;

function drawerStyle() {
  return StyleSheet.flatten(screen.getByTestId('activity-drawer', HIDDEN).props.style);
}

async function renderDrawer(open: boolean, handlers = { onOpenJob: jest.fn(), onSeeAll: jest.fn() }) {
  await render(<ActivityDrawer open={open} jobs={[job]} {...handlers} />);
  return handlers;
}

describe('ActivityDrawer', () => {
  it('is collapsed to zero height and hidden from assistive tech while closed', async () => {
    await renderDrawer(false);
    const drawer = screen.getByTestId('activity-drawer', HIDDEN);
    expect(drawerStyle().height).toBe(0);
    expect(drawer.props.accessibilityElementsHidden).toBe(true);
    expect(drawer.props.pointerEvents).toBe('none');
  });

  it('lays out at natural height while open and routes taps', async () => {
    const handlers = await renderDrawer(true);
    expect(drawerStyle().height).toBeUndefined();
    const row = screen.getByRole('button', { name: /^Morning entry\. / });
    expect(row.props.accessibilityHint).toBe('Opens job details');
    await fireEvent.press(row);
    expect(handlers.onOpenJob).toHaveBeenCalledWith('j1');
    await fireEvent.press(screen.getByLabelText('See all activity'));
    expect(handlers.onSeeAll).toHaveBeenCalled();
  });

  it('never animates height — only opacity and transform', async () => {
    await renderDrawer(true);
    const panel = screen.getByLabelText('See all activity').parent?.parent;
    const flat = StyleSheet.flatten(panel?.props.style) ?? {};
    expect(flat).not.toHaveProperty('height');
  });

  it('stops taking touches and VoiceOver focus the moment it closes', async () => {
    const handlers = { onOpenJob: jest.fn(), onSeeAll: jest.fn() };
    await renderDrawer(true, handlers);
    await act(async () => {
      screen.rerender(<ActivityDrawer open={false} jobs={[job]} {...handlers} />);
    });
    const drawer = screen.getByTestId('activity-drawer', HIDDEN);
    // Hidden from touch and VoiceOver immediately, whatever the animation is doing.
    expect(drawer.props.pointerEvents).toBe('none');
    expect(drawer.props.accessibilityElementsHidden).toBe(true);
  });
});
