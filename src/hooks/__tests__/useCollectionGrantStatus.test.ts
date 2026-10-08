import { act, renderHook } from '@testing-library/react-native';
import { useCollectionGrant, type CollectionGrantGate } from '../useCollectionGrant';
import { useCollectionGrantStatus } from '../useCollectionGrantStatus';

jest.mock('../useCollectionGrant', () => ({ useCollectionGrant: jest.fn() }));

const hook = useCollectionGrant as jest.Mock;

function gate(over: Partial<CollectionGrantGate> = {}): CollectionGrantGate {
  return {
    status: 'missing',
    check: jest.fn().mockResolvedValue('missing'),
    grant: jest.fn(),
    granting: false,
    grantFailed: false,
    ...over,
  };
}

describe('useCollectionGrantStatus (pinned contract v2 API)', () => {
  it.each(['granted', 'missing', 'unknown'] as const)('passes %s through', async (status) => {
    hook.mockReturnValue(gate({ status }));
    const { result } = await renderHook(() => useCollectionGrantStatus());
    expect(result.current.status).toBe(status);
  });

  it('is null while the first answer is pending', async () => {
    hook.mockReturnValue(gate({ status: 'checking' }));
    const { result } = await renderHook(() => useCollectionGrantStatus());
    expect(result.current.status).toBeNull();
  });

  it('refresh asks again and resolves to void', async () => {
    const g = gate();
    hook.mockReturnValue(g);
    const { result } = await renderHook(() => useCollectionGrantStatus());
    let value: unknown = 'unset';
    await act(async () => {
      value = await result.current.refresh();
    });
    expect(g.check).toHaveBeenCalledTimes(1);
    expect(value).toBeUndefined();
  });
});
