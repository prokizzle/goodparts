import { emptyQueueCopy } from '../activityEmptyState';

describe('emptyQueueCopy', () => {
  it('settles the screen and offers the journal when nothing at all is open', () => {
    expect(emptyQueueCopy(false, 0)).toEqual({
      title: 'All settled',
      body: 'Nothing is being processed and no entries have completed today.',
      action: 'journal',
    });
  });

  it('speaks about jobs only, with no way out, while decisions are open above', () => {
    expect(emptyQueueCopy(false, 3)).toEqual({
      title: 'Nothing processing',
      body: 'No entries are being processed right now.',
      action: null,
    });
  });

  it('widens an empty filtered view either way', () => {
    expect(emptyQueueCopy(true, 0).action).toBe('showAll');
    expect(emptyQueueCopy(true, 2)).toEqual({ title: 'All settled', body: 'Nothing here right now.', action: 'showAll' });
  });
});
