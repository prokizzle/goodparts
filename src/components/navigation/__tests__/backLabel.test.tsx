import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { backLabelFromState, useBackLabel } from '../backLabel';

let mockRoot: unknown;
jest.mock('expo-router', () => ({
  useRootNavigationState: () => mockRoot,
  useRoute: () => ({ key: 'entry-detail', name: '[id]' }),
}));

// Root stack → a nested stack per detail folder → the detail screen, as app/_layout.tsx builds it.
const tabs = (focused: string, index?: number) => ({
  key: 'tabs',
  name: '(tabs)',
  state: {
    index: index ?? ['journal', 'parts', 'mentions', 'insights'].indexOf(focused),
    routes: ['journal', 'parts', 'mentions', 'insights'].map((name) => ({ key: `tab-${name}`, name })),
  },
});
const detail = (folder: string, keys: string[]) => ({
  key: `${folder}-stack`,
  name: folder,
  state: { index: keys.length - 1, routes: keys.map((key) => ({ key, name: '[id]' })) },
});
const root = (...routes: unknown[]) => ({ index: routes.length - 1, routes }) as never;

describe('backLabelFromState', () => {
  it.each([
    ['journal', 'Journal'],
    ['parts', 'Parts'],
    ['mentions', 'Mentions'],
    ['insights', 'Insights'],
  ])('names the %s tab when the screen was opened from it', (tab, label) => {
    expect(backLabelFromState(root(tabs(tab), detail('entry', ['entry-detail'])), 'entry-detail')).toBe(label);
  });

  it('has no label when Back returns to another detail screen in the root stack', () => {
    const state = root(tabs('journal'), detail('part', ['part-1']), detail('entry', ['entry-detail']));
    expect(backLabelFromState(state, 'entry-detail')).toBeNull();
  });

  it('has no label when Back returns to an earlier screen in the same nested stack', () => {
    const state = root(tabs('journal'), detail('entry', ['entry-0', 'entry-detail']));
    expect(backLabelFromState(state, 'entry-detail')).toBeNull();
  });

  it('has no label when the state says nothing it can use', () => {
    expect(backLabelFromState(undefined, 'entry-detail')).toBeNull();
    expect(backLabelFromState(root(tabs('journal')), 'entry-detail')).toBeNull();
    expect(backLabelFromState(root(detail('entry', ['entry-detail'])), 'entry-detail')).toBeNull();
    expect(backLabelFromState(root({ key: 'tabs', name: '(tabs)' }, detail('entry', ['entry-detail'])), 'entry-detail')).toBeNull();
    expect(backLabelFromState(root(tabs('journal', -1), detail('entry', ['entry-detail'])), 'entry-detail')).toBeNull();
  });

  it('has no label when the tabs state has no focused index', () => {
    const unfocused = { ...tabs('journal'), state: { routes: tabs('journal').state.routes } };
    expect(backLabelFromState(root(unfocused, detail('entry', ['entry-detail'])), 'entry-detail')).toBeNull();
  });
});

function Probe() {
  const back = useBackLabel();
  return <Text>{`${back.label ?? 'none'}|${back.accessibilityLabel}`}</Text>;
}

describe('useBackLabel', () => {
  it('names the tab and says where Back goes', async () => {
    mockRoot = root(tabs('parts'), detail('entry', ['entry-detail']));
    await render(<Probe />);
    expect(screen.getByText('Parts|Go back to Parts')).toBeTruthy();
  });

  it('falls back to a bare chevron that VoiceOver reads as "Back"', async () => {
    mockRoot = root(tabs('journal'), detail('part', ['part-1']), detail('entry', ['entry-detail']));
    await render(<Probe />);
    expect(screen.getByText('none|Back')).toBeTruthy();
  });
});
