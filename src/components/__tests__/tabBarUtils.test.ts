import { visibleTabRoutes, selectedTabName, navigateToTab } from '../navigation/tabBarUtils';

function makeRoute(name: string) {
  return { key: name, name };
}

describe('visibleTabRoutes', () => {
  it('filters out non-GoodParts tab routes', () => {
    const state = {
      index: 0,
      routes: [makeRoute('journal'), makeRoute('settings'), makeRoute('mentions')],
    };
    const visible = visibleTabRoutes(state);
    expect(visible).toHaveLength(2);
    expect(visible.map((r) => r.name)).toEqual(['journal', 'mentions']);
  });

  it('returns empty when no routes match', () => {
    const state = { index: 0, routes: [makeRoute('unknown')] };
    expect(visibleTabRoutes(state)).toHaveLength(0);
  });
});

describe('selectedTabName', () => {
  it('returns the selected route name when valid', () => {
    const state = { index: 1, routes: [makeRoute('journal'), makeRoute('mentions')] };
    expect(selectedTabName(state)).toBe('mentions');
  });

  it('falls back to journal when selected route is not a tab', () => {
    const state = { index: 0, routes: [makeRoute('settings')] };
    expect(selectedTabName(state)).toBe('journal');
  });

  it('falls back to journal when index is out of bounds', () => {
    const state = { index: 99, routes: [makeRoute('journal')] };
    expect(selectedTabName(state)).toBe('journal');
  });
});

describe('navigateToTab', () => {
  it('returns early when the route is not found', () => {
    const emit = jest.fn();
    const navigate = jest.fn();
    navigateToTab(
      { state: { index: 0, routes: [makeRoute('journal')] }, emitter: { emit }, navigateToTab: navigate },
      'nonexistent',
    );
    expect(emit).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('emits tabPress and navigates when the route exists', () => {
    const emit = jest.fn().mockReturnValue({ defaultPrevented: false });
    const navigate = jest.fn();
    navigateToTab(
      { state: { index: 0, routes: [makeRoute('journal')] }, emitter: { emit }, navigateToTab: navigate },
      'journal',
    );
    expect(emit).toHaveBeenCalledWith({
      type: 'tabPress',
      target: 'journal',
      canPreventDefault: true,
    });
    expect(navigate).toHaveBeenCalledWith('journal');
  });

  it('does not navigate when defaultPrevented', () => {
    const emit = jest.fn().mockReturnValue({ defaultPrevented: true });
    const navigate = jest.fn();
    navigateToTab(
      { state: { index: 0, routes: [makeRoute('journal')] }, emitter: { emit }, navigateToTab: navigate },
      'journal',
    );
    expect(emit).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
