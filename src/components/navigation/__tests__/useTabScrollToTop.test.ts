import { renderHook } from '@testing-library/react-native';
import { useScrollToTop } from 'expo-router';
import { useTabScrollToTop } from '../useTabScrollToTop';

jest.mock('expo-router', () => ({ useScrollToTop: jest.fn() }));

describe('useTabScrollToTop (goodparts-avw)', () => {
  it('hands its ScrollView ref to useScrollToTop, so a reselect scrolls to the top', async () => {
    const { result } = await renderHook(() => useTabScrollToTop());
    expect(useScrollToTop).toHaveBeenCalledWith(result.current);
    expect(result.current.current).toBeNull();
  });
});
