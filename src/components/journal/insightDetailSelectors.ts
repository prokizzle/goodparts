/** Long-form copy when synthesis supplied something distinct; the card body otherwise. */
export function insightDetailBody(insight: { body: string; detailBody?: string }): string {
  const body = insight.body.trim();
  const detail = insight.detailBody?.trim();
  return detail && detail !== body ? detail : body;
}

/** Store updates win over an older route fetch result. */
export function currentInsight<T>(
  storeInsight: T | undefined,
  resolved: { id: string; insight: T | null } | null,
  id: string | undefined,
): T | null | undefined {
  return storeInsight ?? (resolved && resolved.id === id ? resolved.insight : null);
}
