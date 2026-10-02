import { AppState, type AppStateStatus } from 'react-native';
import { renderHook } from '@testing-library/react-native';

const mockArm = jest.fn();
const mockStopColdStart = jest.fn();
const mockResumed = jest.fn();
jest.mock('../../services/funnelMetrics', () => ({
  armColdStartAppOpened: () => {
    mockArm();
    return mockStopColdStart;
  },
  trackAppResumed: () => mockResumed(),
}));

import { useAppOpenedMetric } from '../useAppOpenedMetric';

let emit: (state: AppStateStatus) => void = () => {};
const mockRemove = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    emit = listener as (state: AppStateStatus) => void;
    return { remove: mockRemove } as never;
  });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});

describe('useAppOpenedMetric', () => {
  it('arms the cold start once on mount', async () => {
    await renderHook(() => useAppOpenedMetric());
    expect(mockArm).toHaveBeenCalledTimes(1);
  });

  it('counts background → active as a resume', async () => {
    await renderHook(() => useAppOpenedMetric());
    emit('background');
    emit('active');
    expect(mockResumed).toHaveBeenCalledTimes(1);
  });

  it('does not count inactive → active', async () => {
    await renderHook(() => useAppOpenedMetric());
    emit('inactive');
    emit('active');
    expect(mockResumed).not.toHaveBeenCalled();
  });

  it('stops the cold-start wait and the listener on unmount', async () => {
    const { unmount } = await renderHook(() => useAppOpenedMetric());
    await unmount();
    expect(mockStopColdStart).toHaveBeenCalledTimes(1);
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });
});
