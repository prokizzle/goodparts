import React from 'react';
import { render, screen } from '@testing-library/react-native';

import { WorkingIndicator } from '../WorkingIndicator';
import { ColorsDark } from '../../design-tokens/colors';
import type { PipelineJob } from '../../data/pipeline';

jest.mock('../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => true }));
jest.mock('../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../design-tokens/typography');
  const { ColorsDark: palette } = jest.requireActual('../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const job = (overrides: Partial<PipelineJob>): PipelineJob => ({
  id: 'j1',
  type: 'entry',
  title: 'Entry',
  state: 'running',
  stageIndex: 0,
  stageKey: 'received',
  stageProgress: 0,
  subIndex: 0,
  ...overrides,
});

const colorOf = (text: string) =>
  Object.assign({}, ...[screen.getByText(text).props.style].flat(3).filter(Boolean)).color;

describe('WorkingIndicator', () => {
  it('labels a failed job in errorText while the dot keeps the error tone', async () => {
    await render(<WorkingIndicator job={job({ state: 'failed' })} tone={ColorsDark.error} />);
    expect(colorOf('Needs you')).toBe(ColorsDark.errorText);
  });

  it('labels other states in the tone passed in', async () => {
    await render(<WorkingIndicator job={job({ state: 'queued' })} tone="#123456" />);
    expect(colorOf('Waiting in line')).toBe('#123456');
  });
});
