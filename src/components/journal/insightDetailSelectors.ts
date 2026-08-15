/** GOO-456: the detail screen shows the card summary FIRST, expanded copy
 *  after — the synthesis prompt forbids the detail from repeating the body,
 *  so returning only the detail made the summary vanish exactly when the
 *  user tapped through to read. One paragraph for legacy/blank/duplicate
 *  detail. */
export function insightDetailParagraphs(insight: { body: string; detailBody?: string }): string[] {
  const body = insight.body.trim();
  const detail = insight.detailBody?.trim();
  return detail && detail !== body ? [body, detail] : [body];
}

/** Store updates win over an older route fetch result. */
export function currentInsight<T>(
  storeInsight: T | undefined,
  resolved: { id: string; insight: T | null } | null,
  id: string | undefined,
): T | null | undefined {
  return storeInsight ?? (resolved && resolved.id === id ? resolved.insight : null);
}
