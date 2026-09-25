import { notifyVisitSaved, subscribeVisitSaved } from '../visitSaved';
import type { PartVisitRow } from '../../../supabase/journal';

// GOO-609: the Visit screen tells part detail's recent Visits about a Visit it just saved, so the
// section shows it without a reload. The signal is module-level, so every test unsubscribes.

const ROW: PartVisitRow = Object.freeze({
  id: 'visit-1',
  partId: 'part-1',
  promptId: 'unblend-manager-feel',
  stance: 'curious',
  note: 'It wanted a rest.',
  startedAt: '2026-09-25T10:00:00.000Z',
  completedAt: '2026-09-25T10:04:00.000Z',
});

const unsubscribes: (() => void)[] = [];

function subscribe(listener: (row: PartVisitRow) => void): () => void {
  const unsubscribe = subscribeVisitSaved(listener);
  unsubscribes.push(unsubscribe);
  return unsubscribe;
}

afterEach(() => {
  unsubscribes.splice(0).forEach((unsubscribe) => unsubscribe());
});

describe('the saved-Visit signal', () => {
  it('hands the saved row to every subscriber', () => {
    const first = jest.fn();
    const second = jest.fn();
    subscribe(first);
    subscribe(second);

    notifyVisitSaved(ROW);

    expect(first.mock.calls).toEqual([[ROW]]);
    expect(second.mock.calls).toEqual([[ROW]]);
    expect(first.mock.calls[0][0]).toBe(ROW);
  });

  it('stops telling a subscriber once it unsubscribes, and only that one', () => {
    const gone = jest.fn();
    const staying = jest.fn();
    const unsubscribe = subscribe(gone);
    subscribe(staying);

    unsubscribe();
    notifyVisitSaved(ROW);

    expect(gone).not.toHaveBeenCalled();
    expect(staying.mock.calls).toEqual([[ROW]]);
  });

  it('takes an unsubscribe twice without disturbing anyone else', () => {
    const listener = jest.fn();
    const other = jest.fn();
    const unsubscribe = subscribe(listener);
    subscribe(other);

    unsubscribe();
    unsubscribe();
    notifyVisitSaved(ROW);

    expect(listener).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('does nothing with no subscribers', () => {
    expect(() => notifyVisitSaved(ROW)).not.toThrow();
  });
});
