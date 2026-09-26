import { entryReflectionCard } from '../entryReflectionCard';

// GOO-763: the entry screen's card used to be titled "Reflection" while showing analyze's neutral
// summary. It now shows the worker's reflection under that title, and the summary under its own
// name only when there is no reflection: an older entry, one with no parts to reflect on, or a crisis
// entry, whose summary is the crisis-safe message.
describe('entryReflectionCard', () => {
  it('shows the reflection when there is one', () => {
    expect(entryReflectionCard({ summary: 'S', reflection: '  R?  ' })).toEqual({ title: 'Reflection', text: 'R?' });
  });

  it('falls back to the summary, named as one', () => {
    expect(entryReflectionCard({ summary: ' S ' })).toEqual({ title: 'Summary', text: 'S' });
    expect(entryReflectionCard({ summary: 'S', reflection: '   ' })).toEqual({ title: 'Summary', text: 'S' });
  });

  it('shows nothing when there is neither', () => {
    expect(entryReflectionCard({})).toBeNull();
    expect(entryReflectionCard(undefined)).toBeNull();
    expect(entryReflectionCard({ summary: ' ' })).toBeNull();
  });
});
