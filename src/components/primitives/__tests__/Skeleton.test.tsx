import React from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { Colors } from '../../../design-tokens/colors';
import { Radius } from '../../../design-tokens/spacing';
import { Skeleton, SkeletonCard, SkeletonCards, SkeletonRows } from '../Skeleton';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

interface HostNode {
  type: string;
  props: Record<string, unknown>;
  children: Array<HostNode | string> | null;
}

// Blocks are hidden from accessibility queries on purpose, so walk the rendered
// host tree instead.
function hostNodes(): HostNode[] {
  const walk = (node: HostNode | string): HostNode[] =>
    typeof node === 'string' ? [] : [node, ...(node.children ?? []).flatMap(walk)];
  const json = screen.toJSON() as HostNode | HostNode[] | null;
  return (Array.isArray(json) ? json : json ? [json] : []).flatMap(walk);
}

const styleOf = (node: HostNode): ViewStyle => StyleSheet.flatten(node.props.style as ViewStyle) ?? {};

describe('Skeleton', () => {
  it('paints a surface-coloured block with default metrics, hidden from screen readers', async () => {
    await render(<Skeleton />);
    const [block] = hostNodes();
    expect(styleOf(block)).toEqual({
      width: '100%',
      height: 12,
      borderRadius: Radius.xs,
      backgroundColor: Colors.surface,
    });
    expect(block.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(block.props.accessibilityElementsHidden).toBe(true);
  });

  it('takes width, height, radius and an extra style', async () => {
    await render(<Skeleton width={40} height={20} radius={Radius.full} style={{ marginTop: 4 }} />);
    expect(styleOf(hostNodes()[0])).toMatchObject({ width: 40, height: 20, borderRadius: Radius.full, marginTop: 4 });
  });
});

describe('SkeletonCard', () => {
  it('draws a title bar plus the requested lines on the card fill', async () => {
    await render(<SkeletonCard lines={2} />);
    const nodes = hostNodes();
    expect(styleOf(nodes[0]).backgroundColor).toBe(Colors.surfaceCard);
    // card + title bar + 2 lines; the last line runs short
    expect(nodes).toHaveLength(4);
    expect(styleOf(nodes[3]).width).toBe('60%');
  });

  it('defaults to three lines', async () => {
    await render(<SkeletonCard />);
    expect(hostNodes()).toHaveLength(5);
  });
});

describe('loading regions', () => {
  const countWhere = (match: (s: ViewStyle) => boolean) => hostNodes().filter((n) => match(styleOf(n) ?? {})).length;

  it('SkeletonCards announces a single busy progressbar', async () => {
    await render(<SkeletonCards count={2} lines={1} />);
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(countWhere((s) => s.backgroundColor === Colors.surfaceCard)).toBe(2);
  });

  it('SkeletonCards defaults to three cards', async () => {
    await render(<SkeletonCards />);
    expect(countWhere((s) => s.backgroundColor === Colors.surfaceCard)).toBe(3);
  });

  it('SkeletonRows announces a single busy progressbar over its rows', async () => {
    await render(<SkeletonRows count={4} />);
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    expect(countWhere((s) => s.borderRadius === Radius.full)).toBe(4);
  });

  it('SkeletonRows defaults to three rows', async () => {
    await render(<SkeletonRows />);
    expect(countWhere((s) => s.borderRadius === Radius.full)).toBe(3);
  });
});
