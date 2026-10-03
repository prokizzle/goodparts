import { renderHook } from '@testing-library/react-native';
import { useJournalStore } from '../../../../store/journalStore';
import { useNeedsYouCount } from '../useNeedsYouCount';

jest.mock('../../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));

const mockStore = useJournalStore as unknown as jest.Mock;
const prompt = (id: string, over: Record<string, unknown>) => ({ id, text: '', priority: 4, targetId2: null, payload: null, ...over });

it('counts the cards the inbox shows, skipping prompts whose targets are gone', async () => {
  const state = {
    parts: [{ id: 'a', name: 'Fixer' }, { id: 'b', name: 'The Protector' }],
    mentions: [],
    serverPrompts: [
      prompt('pm', { type: 'disambiguate', targetKind: 'part', targetId: 'a', targetId2: 'b' }),
      prompt('rn', { type: 'rename', targetKind: 'part', targetId: 'a', payload: { suggestedName: 'The Fixer' } }),
      prompt('gone', { type: 'disambiguate', targetKind: 'part', targetId: 'a', targetId2: 'zz' }),
    ],
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  const { result } = await renderHook(() => useNeedsYouCount());
  expect(result.current).toBe(2);
});
