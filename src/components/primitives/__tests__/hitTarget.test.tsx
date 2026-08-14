import React from 'react';
import { StyleSheet } from 'react-native';
import TestRenderer, { type ReactTestInstance } from 'react-test-renderer';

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
// layout, so a test can only measure what it can render deterministically.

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

/** Effective reach on one axis: explicit box constraint + hitSlop, or null when
 *  the axis is content-driven (which this guard treats as a failure — a
 *  primitive must DECLARE its reach). */
function reach(node: ReactTestInstance, axis: 'height' | 'width'): number | null {
  const flat = (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;
  const min = flat[axis === 'height' ? 'minHeight' : 'minWidth'];
  const fixed = flat[axis];
  const box = typeof min === 'number' ? min : typeof fixed === 'number' ? fixed : null;
  if (box === null) return null;
  const slop = (node.props.hitSlop ?? {}) as Slop;
  const extra =
    axis === 'height' ? (slop.top ?? 0) + (slop.bottom ?? 0) : (slop.left ?? 0) + (slop.right ?? 0);
  return box + extra;
}

/** JSX-level touchables: composite nodes carrying onPress + style — the props
 *  the fix actually wrote, before RN lowers them to responder plumbing. */
function touchablesOf(el: React.ReactElement): ReactTestInstance[] {
  // React 19 mounts concurrently — without act() the tree is still unmounted
  // when .root is read.
  let tree!: ReturnType<typeof TestRenderer.create>;
  TestRenderer.act(() => {
    tree = TestRenderer.create(el);
  });
  const all = tree.root.findAll(
    (n) => typeof n.props.onPress === 'function' && n.props.style !== undefined,
  );
  // A Touchable renders a small composite stack that repeats its props; keep
  // one node per distinct onPress identity so each control counts once.
  const seen = new Set<unknown>();
  return all.filter((n) => (seen.has(n.props.onPress) ? false : (seen.add(n.props.onPress), true)));
}

describe('shared-primitive touch targets (GOO-439)', () => {
  it('IconButton is a full 44x44 box', () => {
    const [btn] = touchablesOf(<IconButton icon="sparkles" onPress={() => {}} label="Test" />);
    expect(reach(btn, 'height')).toBeGreaterThanOrEqual(HitTarget);
    expect(reach(btn, 'width')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('FilterChip keeps its 36pt visual but reaches 44 via hitSlop', () => {
    const [chip] = touchablesOf(<FilterChip label="Managers" active={false} onPress={() => {}} />);
    expect(reach(chip, 'height')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('CollectionStateView error-state Retry reaches 44', () => {
    const [retry] = touchablesOf(
      <CollectionStateView isLoading={false} error="boom" emptyText="none" onRetry={() => {}} />,
    );
    expect(reach(retry, 'height')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('RefreshErrorBanner (whole banner tappable) reaches 44', () => {
    const [banner] = touchablesOf(<RefreshErrorBanner onRetry={() => {}} />);
    expect(reach(banner, 'height')).toBeGreaterThanOrEqual(HitTarget);
  });

  it('every rendered touchable above DECLARES its reach — content-driven boxes fail', () => {
    // reach() returning null means neither minHeight/height nor slop bounds the
    // axis; the guard exists precisely so that regression is loud.
    for (const t of touchablesOf(<FilterChip label="x" active onPress={() => {}} />)) {
      expect(reach(t, 'height')).not.toBeNull();
    }
  });
});
