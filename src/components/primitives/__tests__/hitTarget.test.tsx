import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';

import { HitTarget } from '../../../design-tokens/spacing';
import { IconButton } from '../IconButton';
import { CollectionStateView, RefreshErrorBanner } from '../CollectionStateView';
import { FilterChip } from '../../journal/FilterChip';

// GOO-439 guard: every touchable in the shared-primitive tier must reach the
// 44pt floor — via its own box (height/minHeight, width/minWidth) or hitSlop.
// This is the enforcement point the ticket asked for: screens increasingly
// compose these primitives, so a primitive that shrinks below the floor would
// silently break every consumer. Screen-local touchables were fixed in the
// same sweep and are pinned by review, not by this test — RN has no static
// layout, so a test can only measure declared constraints. Queries go through
// RTL by role (react-test-renderer is banned from src/ since GOO-393); the
// host element receives both the resolved style and hitSlop, which is all the
// reach arithmetic needs.

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

interface Slop {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface HostTouchable {
  props: { style?: unknown; hitSlop?: Slop | number };
}

/** Effective reach on one axis: explicit box constraint + hitSlop, or null when
 *  the axis is content-driven (which this guard treats as a failure — a
 *  primitive must DECLARE its reach). */
function reach(node: HostTouchable, axis: 'height' | 'width'): number | null {
  const flat = (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;
  const min = flat[axis === 'height' ? 'minHeight' : 'minWidth'];
  const fixed = flat[axis];
  const box = typeof min === 'number' ? min : typeof fixed === 'number' ? fixed : null;
  if (box === null) return null;
  const slop = node.props.hitSlop;
  const inset: Slop = typeof slop === 'number' ? { top: slop, bottom: slop, left: slop, right: slop } : (slop ?? {});
  const extra =
    axis === 'height'
      ? (inset.top ?? 0) + (inset.bottom ?? 0)
      : (inset.left ?? 0) + (inset.right ?? 0);
  return box + extra;
}

describe('shared-primitive touch targets (GOO-439)', () => {
  it('IconButton is a full 44x44 box', async () => {
    const screen = await render(<IconButton icon="sparkles" onPress={() => {}} label="Test" />);
    const btn = screen.getByRole('button');
    expect(reach(btn, 'height')).toBeGreaterThanOrEqual(HitTarget);
    expect(reach(btn, 'width')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('FilterChip keeps its 36pt visual but reaches 44 via hitSlop', async () => {
    const screen = await render(<FilterChip label="Managers" active={false} onPress={() => {}} />);
    expect(reach(screen.getByRole('button'), 'height')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('CollectionStateView error-state Retry reaches 44', async () => {
    const screen = await render(
      <CollectionStateView isLoading={false} error="boom" emptyText="none" onRetry={() => {}} />,
    );
    expect(reach(screen.getByRole('button'), 'height')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('RefreshErrorBanner (whole banner tappable) reaches 44', async () => {
    const screen = await render(<RefreshErrorBanner onRetry={() => {}} />);
    expect(reach(screen.getByRole('button'), 'height')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('every guarded touchable DECLARES its reach — content-driven boxes fail', async () => {
    // reach() returning null means neither minHeight/height nor slop bounds the
    // axis; the guard exists precisely so that regression is loud.
    const screen = await render(<FilterChip label="x" active onPress={() => {}} />);
    for (const t of screen.getAllByRole('button')) {
      expect(reach(t, 'height')).not.toBeNull();
    }
  });
});
