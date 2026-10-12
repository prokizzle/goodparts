/** "1 entry" / "N entries" for list rows that count a part's or person's entries (GOO-1070). */
export function entryCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'entry' : 'entries'}`;
}
