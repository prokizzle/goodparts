/**
 * Turning product state into funnel event properties (GOO-776). Pure. Every answer is one of the
 * taxonomy's enum values; nothing here passes an id, a name or any text through.
 */
import {
  FUNNEL_PRODUCT_IDS,
  SESSION_SOURCES,
  type FunnelEventProperties,
  type FunnelPeriod,
  type FunnelProductId,
  type SessionSource,
} from './posthogEvents';

/**
 * What a take answers: a reflection on an insight is `insight`; a take on a prompt card, with a
 * server id or a local prompt's key, is `prompt`; everything else, including a reflection on a
 * part, a mention or an entry, is `journal`.
 */
export function sessionSourceFor(take: {
  readonly promptId: string | null;
  readonly promptKey?: string | null;
  readonly subjectKind?: string | null;
}): SessionSource {
  if (take.subjectKind === 'insight') return 'insight';
  if (take.promptId !== null || (take.promptKey ?? null) !== null) return 'prompt';
  return 'journal';
}

/** Whether the account already has a journal, or `unknown` while that cannot be told yet. */
export type JournalHistory = 'some' | 'none' | 'unknown';

/**
 * `some`: entries on screen, or saves the server has counted, whether or not a load has finished.
 * `none`: a load has applied and found neither. `unknown`: nothing has loaded yet, which includes a
 * failed first load; the store's empty defaults then say nothing about the account.
 */
export function journalHistory(state: {
  readonly entries?: readonly unknown[] | null;
  readonly trialEntriesUsed?: number | null;
  readonly loadsApplied?: number;
}): JournalHistory {
  if ((state.entries?.length ?? 0) > 0 || (state.trialEntriesUsed ?? 0) > 0) return 'some';
  return (state.loadsApplied ?? 0) > 0 ? 'none' : 'unknown';
}

/** A value read back from storage, if it is a session source. */
export function parseSessionSource(value: string | null): SessionSource | null {
  return SESSION_SOURCES.find((source) => source === value) ?? null;
}

/**
 * The product a RevenueCat identifier names, or `other`. Google Play appends the base plan
 * (`…annual:annual`), which is dropped first.
 */
export function funnelProductId(identifier: string | null | undefined): FunnelProductId {
  const base = typeof identifier === 'string' ? identifier.split(':')[0] : '';
  return FUNNEL_PRODUCT_IDS.find((id) => id !== 'other' && id === base) ?? 'other';
}

const PERIOD_BY_PRODUCT: Readonly<Record<FunnelProductId, FunnelPeriod>> = {
  'com.feelingmindful.goodparts.annual': 'annual',
  'com.feelingmindful.goodparts.monthly': 'monthly',
  other: 'other',
};

/** The two purchase properties, and only those. */
export function purchaseProps(identifier: string | null | undefined): FunnelEventProperties<'purchase_started'> {
  const productId = funnelProductId(identifier);
  return { product_id: productId, period: PERIOD_BY_PRODUCT[productId] };
}

/** The store product a paywall row stands for: a package's product, or the product itself. */
export function paywallItemProductIdentifier(item: unknown): string | null {
  if (typeof item !== 'object' || item === null) return null;
  const row = item as { packageType?: unknown; identifier?: unknown; product?: { identifier?: unknown } | null };
  const identifier = row.packageType ? row.product?.identifier : row.identifier;
  return typeof identifier === 'string' ? identifier : null;
}

/** A return from the background, the only AppState change that counts as a resume. */
export function isResumeTransition(previous: string | null, next: string): boolean {
  return previous === 'background' && next === 'active';
}
