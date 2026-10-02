import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import * as Sentry from '@sentry/react-native';
import Purchases, { CustomerInfo, PurchasesPackage, PurchasesStoreProduct } from 'react-native-purchases';
import { addAppBreadcrumb } from '../services/sentry';
import { toError } from '../utils/errors';
import { configureRevenueCat, identifyRevenueCatUser, ENTITLEMENT_ID } from './config';

/** Whether the SDK customer has to be logged out before this journal session may call logIn. */
export function revenueCatNeedsLogout(input: {
  sdkIsAnonymous: boolean | null;
  sdkAppUserId: string | null;
  previousUid: string | null;
  uid: string | null;
  isAnonymous: boolean;
  aliasPrevious: boolean;
}): boolean {
  const journalIsAnonymous = input.uid === null || input.isAnonymous;
  if (input.sdkIsAnonymous === true) {
    if (journalIsAnonymous) return Boolean(input.previousUid && input.previousUid !== input.uid && !input.aliasPrevious);
    return !input.aliasPrevious;
  }
  return journalIsAnonymous || input.sdkAppUserId !== input.uid;
}

export function isIntentionalIdentityGuard(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.message === 'Purchases are unavailable right now. Please try again later.'
    || error.message === 'RevenueCat identity is not ready.'
    || error.message.startsWith('Auth session changed');
}
import { isPurchaseUserCancelled, isBillingNotAllowedError, isRevenueCatConfigurationError } from './errors';
import {
  loadPaywallProducts,
  hasPurchasableContent,
  nextProductRetryDelay,
  PaywallProductsResult,
  PAYWALL_PRODUCT_IDS,
} from './loadPaywallProducts';
import {
  buildProductLoadReport,
  classifyProductLoadFailure,
  failureSide,
  productsUnavailableReason as reasonForFailure,
  readStorefrontCountry,
  ProductsUnavailableReason,
} from './productLoadReport';
import { buildPurchaseFailureContext } from './purchaseFailureReport';
import { syncGoodPartsPostHogUser } from '../services/posthog';
import { useJournalStore } from '../store/journalStore';
import { withTimeout } from '../services/recordingAsync';

interface RCContextValue {
  customerInfo: CustomerInfo | null;
  isPro: boolean;
  isReady: boolean;
  /** Set when RevenueCat failed to configure; purchases are unavailable. */
  error: string | null;
  offerings: PurchasesPackage[] | null;
  activeProducts: PurchasesStoreProduct[] | null;
  /** True when product loading has given up (retries exhausted) with nothing to sell. */
  productsUnavailable: boolean;
  /** Why products are unavailable, set alongside `productsUnavailable`; null otherwise. */
  productsUnavailableReason: ProductsUnavailableReason | null;
  /** Restarts the product-load retry cycle (e.g. from the paywall's Try Again). */
  retryLoadProducts: () => void;
  /**
   * Restarts the cycle only if the last one ended unavailable (the paywall calls this on
   * open). Unlike Try Again it leaves `productsUnavailable` and its reason set until a load
   * returns something to sell, so the trial gate stays open meanwhile.
   */
  loadProductsIfUnavailable: () => void;
  refreshCustomerInfo: () => Promise<CustomerInfo>;
  /**
   * Drop RevenueCat's cached customer info, fetch it afresh (which updates `isPro`), and resolve
   * whether the entitlement is active. For a decision the cached answer is too stale to make: the
   * server's trial refusal (GOO-764). Rejects when RevenueCat cannot be asked.
   */
  refreshEntitlement: () => Promise<boolean>;
  syncPurchases: (targetUid?: string) => Promise<CustomerInfo>;
  /**
   * `onReachStore` runs once every preflight check has passed, just before the SDK call: the
   * funnel's `purchase_started` (GOO-776), which a local refusal must not count.
   */
  purchasePackage: (pkg: PurchasesPackage, onReachStore?: () => void) => Promise<CustomerInfo>;
  purchaseProduct: (product: PurchasesStoreProduct, onReachStore?: () => void) => Promise<CustomerInfo>;
  restorePurchases: () => Promise<CustomerInfo>;
}

const RCContext = createContext<RCContextValue | null>(null);
const SYNC_PURCHASES_TIMEOUT_MS = 10_000;

function hasActiveEntitlement(info: CustomerInfo | null): boolean {
  return info?.entitlements.active[ENTITLEMENT_ID]?.isActive ?? false;
}

/** Where the live product-load cycle stands. */
type ProductCycleState = 'idle' | 'loading' | 'loaded' | 'unavailable';

// One capture at exhaustion (not per attempt) so a store outage or misconfiguration
// is visible in Sentry without per-retry noise. The payload, including the
// fingerprint that separates configuration, network and store causes, is built in
// productLoadReport.ts; the storefront read there is guarded and time-boxed, so
// this never throws and never hangs.
async function reportExhaustedProductLoad(result: PaywallProductsResult, attempts: number): Promise<void> {
  const storefront = await readStorefrontCountry(Purchases);
  const report = buildProductLoadReport({
    failure: result.failure,
    attempts,
    productIds: PAYWALL_PRODUCT_IDS,
    storefront,
  });
  Sentry.captureMessage(report.message, report.context);
}

export function RevenueCatProvider({ children }: { children: React.ReactNode }) {
  const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null);
  const [offerings, setOfferings] = useState<PurchasesPackage[] | null>(null);
  const [activeProducts, setActiveProducts] = useState<PurchasesStoreProduct[] | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [productsUnavailable, setProductsUnavailable] = useState(false);
  const [productsUnavailableReason, setProductsUnavailableReason] = useState<ProductsUnavailableReason | null>(null);
  const uid = useJournalStore((s) => s.uid);
  const sessionEpoch = useJournalStore((s) => s.sessionEpoch);
  const isLoading = useJournalStore((s) => s.isLoading);
  const isAnonymous = useJournalStore((s) => s.isAnonymous);
  const posthogAliasPrevious = useJournalStore((s) => s.posthogAliasPrevious);
  const sessionRef = useRef({ uid, sessionEpoch, isAnonymous, isLoading, posthogAliasPrevious });
  sessionRef.current = { uid, sessionEpoch, isAnonymous, isLoading, posthogAliasPrevious };
  const identifiedUidRef = useRef<string | null>(null);
  const desiredUidRef = useRef<string | null>(null);
  const identityGenerationRef = useRef(0);
  const identityQueueRef = useRef<Promise<void>>(Promise.resolve());
  const identifyRef = useRef<{ uid: string; generation: number; promise: Promise<CustomerInfo | null> } | null>(null);
  const lateIdentifyRef = useRef<(targetUid: string) => Promise<CustomerInfo | null>>(async () => null);
  const logoutRef = useRef<Promise<CustomerInfo> | null>(null);
  const configuredRef = useRef(false);
  const setupIdentityRef = useRef<{ isAnonymous: boolean | null; appUserId: string | null } | null>(null);
  const needsLogoutRef = useRef(false);
  const logoutCompleteRef = useRef(false);
  const posthogResetSucceededRef = useRef(true);
  const posthogResetSessionEpochRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logoutRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [logoutRetryCount, setLogoutRetryCount] = useState(0);
  // Monotonic token identifying the current load cycle. Starting a new cycle
  // (initial load or Try Again) bumps it, which turns any in-flight load or
  // already-scheduled retry from an older cycle into a no-op — so at most one
  // cycle is live and retryTimerRef only ever holds the live cycle's timer.
  const loadGenRef = useRef(0);
  // A ref, not state: the paywall's open-time check has to see the answer
  // synchronously, so two opens in one tick cannot start two cycles.
  const productCycleRef = useRef<ProductCycleState>('idle');

  // Ends the live cycle with nothing to sell: the paywall shows Try Again under
  // the reason's copy, and the trial gate fails open (src/data/trial.ts).
  const markProductsUnavailable = useCallback((reason: ProductsUnavailableReason) => {
    productCycleRef.current = 'unavailable';
    setProductsUnavailable(true);
    setProductsUnavailableReason(reason);
  }, []);

  // loadPaywallProducts never throws, so a cycle that did is a bug in this file,
  // not a store condition. Report it instead of swallowing it, and if it was the
  // live cycle, settle on Try Again rather than leaving the paywall on skeletons.
  const settleThrownCycle = useCallback((e: unknown, gen: number, flow: string) => {
    Sentry.captureException(toError(e), {
      tags: { module: 'revenuecat', operation: 'load_products', flow },
    });
    if (cancelledRef.current || gen !== loadGenRef.current) return;
    markProductsUnavailable('unknown');
  }, [markProductsUnavailable]);

  // Loads offerings/products with backoff retries. A failed or empty load never
  // sets the provider-level `error` — the store may just not be serving the
  // products yet (new products propagate for hours after ASC creation), so we
  // retry and let the paywall show a recoverable state instead of killing
  // purchases until the next app launch.
  const runProductLoad = useCallback(async (attempt: number, gen: number) => {
    // Check staleness before the fetch too — a stale timer firing shouldn't
    // hit the store just to have its result discarded.
    if (cancelledRef.current || gen !== loadGenRef.current) return;
    const result = await loadPaywallProducts();
    if (cancelledRef.current || gen !== loadGenRef.current) return;
    if (result.offerings) setOfferings(result.offerings);
    if (result.products) setActiveProducts(result.products);
    if (hasPurchasableContent(result)) {
      productCycleRef.current = 'loaded';
      setProductsUnavailable(false);
      setProductsUnavailableReason(null);
      addAppBreadcrumb('purchases', 'RevenueCat products loaded', {
        packageCount: result.offerings?.length ?? 0,
        productCount: result.products?.length ?? 0,
        attempt,
      });
      return;
    }
    const delay = nextProductRetryDelay(attempt);
    if (delay !== null) {
      addAppBreadcrumb('purchases', 'RevenueCat products empty, retrying', { attempt, delay }, 'warning');
      retryTimerRef.current = setTimeout(() => {
        runProductLoad(attempt + 1, gen).catch((e) => settleThrownCycle(e, gen, 'revenuecat.productRetry'));
      }, delay);
      return;
    }
    markProductsUnavailable(reasonForFailure(result.failure));
    addAppBreadcrumb(
      'purchases',
      'RevenueCat products unavailable after retries',
      { category: classifyProductLoadFailure(result.failure), failureSide: failureSide(result.failure) },
      'warning',
    );
    await reportExhaustedProductLoad(result, attempt + 1);
  }, [markProductsUnavailable, settleThrownCycle]);

  // Starts a fresh load cycle: invalidates any in-flight cycle via the
  // generation bump, cancels the live timer, and begins at attempt 0.
  // `keepUnavailable` leaves the unavailable state and its reason in place until
  // the cycle loads something or gives up again.
  const startProductCycle = useCallback((keepUnavailable: boolean) => {
    loadGenRef.current += 1;
    const gen = loadGenRef.current;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    productCycleRef.current = 'loading';
    if (!keepUnavailable) {
      setProductsUnavailable(false);
      setProductsUnavailableReason(null);
    }
    runProductLoad(0, gen).catch((e) => settleThrownCycle(e, gen, 'revenuecat.productLoad'));
  }, [runProductLoad, settleThrownCycle]);

  // Launch and Try Again: the paywall shows its loading state while this runs.
  const retryLoadProducts = useCallback(() => startProductCycle(false), [startProductCycle]);

  // The launch cycle gives up after 5s/30s/120s, so a user who opens the paywall
  // later would otherwise sit on "unavailable" until they thought to press Try
  // Again. Only a cycle that ended unavailable is restarted: a running one is left
  // alone, a loaded one has nothing to fix, and an idle one means bootstrap never
  // got as far as loading products.
  //
  // This refresh keeps `productsUnavailable` set. The trial gate fails open only
  // while it is (src/data/trial.ts), and RecordingProvider opens the paywall by
  // itself after a trial_exhausted rejection; clearing it here would lock recording
  // for the whole retry ladder and hide the reason and Try Again behind skeletons.
  const loadProductsIfUnavailable = useCallback(() => {
    if (productCycleRef.current !== 'unavailable') return;
    startProductCycle(true);
  }, [startProductCycle]);

  useEffect(() => {
    cancelledRef.current = false;
    const setupSession = sessionRef.current;
    const setupIdentityGeneration = identityGenerationRef.current;
    const setup = async () => {
      let sdkIsAnonymous: boolean | null = null;
      let sdkAppUserId: string | null = null;
      try {
        configureRevenueCat();
        configuredRef.current = true;
        sdkIsAnonymous = await Purchases.isAnonymous();
        sdkAppUserId = await Purchases.getAppUserID();
        const info = await Purchases.getCustomerInfo();
        if (cancelledRef.current) return;
        if (
          sessionRef.current.uid === setupSession.uid
          && sessionRef.current.sessionEpoch === setupSession.sessionEpoch
          && identityGenerationRef.current === setupIdentityGeneration
        ) {
          setCustomerInfo(info);
        }
        addAppBreadcrumb('purchases', 'RevenueCat configured');
        // Product loading is deliberately outside the fatal path: configure
        // succeeded, so purchases/identify/restore all work even if the
        // catalog is temporarily unfetchable.
        retryLoadProducts();
      } catch (e) {
        if (isBillingNotAllowedError(e)) {
          addAppBreadcrumb('purchases', 'RevenueCat unavailable: billing not supported on this device', undefined, 'info');
        } else if (__DEV__ && isRevenueCatConfigurationError(e)) {
          // Expected in a dev build using the test API-key fallback with no Test
          // Store products (GOODPARTS-IOS-Y / -K) — breadcrumb only, don't report.
          // A PRODUCTION ConfigurationError still falls through to Sentry below.
          addAppBreadcrumb('purchases', 'RevenueCat not configured in dev (no products), not reported', undefined, 'info');
        } else {
          addAppBreadcrumb('purchases', 'RevenueCat bootstrap failed', undefined, 'warning');
          Sentry.captureException(e, {
            tags: {
              module: 'revenuecat',
              phase: 'bootstrap',
              operation: 'provider_setup',
              flow: 'revenuecat',
            },
          });
        }
        if (!cancelledRef.current) setError(String(e));
      } finally {
        if (!cancelledRef.current) {
          const currentSession = sessionRef.current;
          setupIdentityRef.current = { isAnonymous: sdkIsAnonymous, appUserId: sdkAppUserId };
          if (!currentSession.isLoading && (currentSession.uid === null || currentSession.isAnonymous)
            && posthogResetSessionEpochRef.current !== currentSession.sessionEpoch) {
            posthogResetSucceededRef.current = syncGoodPartsPostHogUser(null);
            posthogResetSessionEpochRef.current = currentSession.sessionEpoch;
          }
          needsLogoutRef.current = !currentSession.isLoading
            && !(currentSession.uid && identifiedUidRef.current === currentSession.uid)
            && revenueCatNeedsLogout({
            sdkIsAnonymous,
            sdkAppUserId,
            previousUid: identifiedUidRef.current ?? identifyRef.current?.uid ?? null,
            uid: currentSession.uid,
            isAnonymous: currentSession.isAnonymous,
            aliasPrevious: currentSession.posthogAliasPrevious,
          });
          logoutCompleteRef.current = currentSession.uid === null && sdkIsAnonymous === true;
          setIsReady(true);
        }
      }
    };
    setup();
    return () => {
      cancelledRef.current = true;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [retryLoadProducts]);

  // Aliases the RevenueCat customer to the app uid, de-duplicated: if a
  // logIn for this uid is already in flight (e.g. the effect and a purchase race),
  // both await the same promise instead of issuing concurrent logIns. Returns the
  // CustomerInfo from logIn (no extra getCustomerInfo round-trip), or null if the
  // uid is already identified.
  const syncPostHogUser = useCallback((targetUid: string, aliasPrevious = false) => {
    const synced = syncGoodPartsPostHogUser(targetUid, aliasPrevious && posthogResetSucceededRef.current);
    if (!synced) posthogResetSucceededRef.current = false;
  }, []);

  // Raw SDK logIn with no queue of its own, for callers that already hold the identity
  // queue (syncPurchases). Queuing runIdentify from inside a queued task would deadlock.
  const identifyNow = useCallback((targetUid: string): Promise<CustomerInfo | null> => {
    if (identifiedUidRef.current === targetUid) return Promise.resolve(null);
    const promise = identifyRevenueCatUser(targetUid).then((info) => {
      if (desiredUidRef.current === targetUid) identifiedUidRef.current = targetUid;
      return info;
    });
    return promise;
  }, []);

  const runIdentify = useCallback((targetUid: string, aliasPrevious = false): Promise<CustomerInfo | null> => {
    const requestedSession = useJournalStore.getState();
    if (requestedSession.uid !== targetUid) return Promise.resolve(null);
    const sessionIsCurrent = () => {
      const currentSession = useJournalStore.getState();
      return currentSession.uid === targetUid && currentSession.sessionEpoch === requestedSession.sessionEpoch;
    };
    const syncCurrentPostHogUser = () => {
      const currentSession = useJournalStore.getState();
      syncPostHogUser(targetUid, aliasPrevious && currentSession.posthogAliasPrevious);
    };
    logoutCompleteRef.current = false;
    if (desiredUidRef.current !== targetUid) {
      desiredUidRef.current = targetUid;
      identityGenerationRef.current += 1;
      setCustomerInfo(null);
    }
    const generation = identityGenerationRef.current;
    if (identifiedUidRef.current === targetUid && !identifyRef.current && !logoutRef.current && sessionIsCurrent()) {
      syncCurrentPostHogUser();
      return Promise.resolve(null);
    }
    const inFlight = identifyRef.current;
    if (inFlight?.uid === targetUid && inFlight.generation === generation) return inFlight.promise;

    const operation = identityQueueRef.current.then(async () => {
      if (generation !== identityGenerationRef.current || desiredUidRef.current !== targetUid || !sessionIsCurrent()) return null;
      if (identifiedUidRef.current === targetUid) {
        syncCurrentPostHogUser();
        return null;
      }
      const info = await identifyRevenueCatUser(targetUid);
      if (generation !== identityGenerationRef.current || desiredUidRef.current !== targetUid || !sessionIsCurrent()) return null;
      identifiedUidRef.current = targetUid;
      syncCurrentPostHogUser();
      return info;
    });
    identityQueueRef.current = operation.then(() => undefined, () => undefined);
    const reconcileLatestIdentity = () => {
      const desiredUid = desiredUidRef.current;
      if (desiredUid && desiredUid !== targetUid) {
        identifiedUidRef.current = null;
        void lateIdentifyRef.current(desiredUid).catch(() => {});
      }
    };
    void operation.then(reconcileLatestIdentity, reconcileLatestIdentity);
    const promise = operation.finally(() => {
      if (identifyRef.current?.generation === generation) identifyRef.current = null;
    });
    identifyRef.current = { uid: targetUid, generation, promise };
    return promise;
  }, [syncPostHogUser]);
  lateIdentifyRef.current = runIdentify;

  // PostHog identity is independent of RevenueCat availability; bootstrap errors
  // must not leave analytics attached to a previous account.
  useEffect(() => {
    const sdkIdentity = setupIdentityRef.current;
    if (!isReady || isLoading || !sdkIdentity) return;
    needsLogoutRef.current = !(uid && identifiedUidRef.current === uid) && revenueCatNeedsLogout({
      sdkIsAnonymous: sdkIdentity.isAnonymous,
      sdkAppUserId: sdkIdentity.appUserId,
      previousUid: identifiedUidRef.current ?? identifyRef.current?.uid ?? null,
      uid,
      isAnonymous,
      aliasPrevious: posthogAliasPrevious,
    });
  }, [isReady, isLoading, uid, sessionEpoch, isAnonymous, posthogAliasPrevious]);

  useEffect(() => {
    // isLoading is a dependency on purpose. Bootstrap sets the anonymous uid while
    // auth is still loading; if this effect bails then and is not run again when
    // loading flips off, the later identify aliases onto the previous person.
    if (!isReady || isLoading || !uid || !isAnonymous
      || posthogResetSessionEpochRef.current === sessionEpoch) return;
    let cancelled = false;
    const epoch = sessionEpoch;
    const targetUid = uid;
    const queued = identityQueueRef.current.then(() => {
      if (cancelled) return;
      const session = useJournalStore.getState();
      if (session.uid !== targetUid || session.sessionEpoch !== epoch || session.isLoading || !session.isAnonymous) return;
      if (posthogResetSessionEpochRef.current === epoch) return;
      posthogResetSucceededRef.current = syncGoodPartsPostHogUser(null);
      posthogResetSessionEpochRef.current = epoch;
    });
    identityQueueRef.current = queued.then(() => undefined, () => undefined);
    return () => { cancelled = true; };
  }, [isReady, isLoading, uid, sessionEpoch, isAnonymous]);

  const runLogout = useCallback((resetPostHog = true): Promise<CustomerInfo> => {
    if (desiredUidRef.current !== null) {
      desiredUidRef.current = null;
      identityGenerationRef.current += 1;
    }
    const inFlight = logoutRef.current;
    if (inFlight) return inFlight;
    setCustomerInfo(null);
    const operation = identityQueueRef.current.then(async () => {
      if (resetPostHog) posthogResetSucceededRef.current = syncGoodPartsPostHogUser(null);
      return Purchases.logOut();
    });
    identityQueueRef.current = operation.then(() => undefined, () => undefined);
    const promise = operation
      .then((info) => {
        identifiedUidRef.current = null;
        setupIdentityRef.current = { isAnonymous: true, appUserId: null };
        needsLogoutRef.current = false;
        logoutCompleteRef.current = true;
        setLogoutRetryCount(0);
        return info;
      })
      .finally(() => {
      if (logoutRef.current === promise) logoutRef.current = null;
    });
    logoutRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    if (!isReady || isLoading || !uid) return;
    let cancelled = false;
    const epoch = sessionEpoch;
    const targetUid = uid;
    const alias = posthogAliasPrevious;
    const anonymous = isAnonymous;
    const syncAfterReset = () => {
      if (cancelled) return;
      const queued = identityQueueRef.current.then(() => {
        if (cancelled) return;
        const session = useJournalStore.getState();
        if (session.uid !== targetUid || session.sessionEpoch !== epoch || session.isLoading) return;
        if (alias && !session.posthogAliasPrevious) return;
        // Do not alias until any reset for this identity transition has finished.
        if (alias && anonymous && posthogResetSessionEpochRef.current !== epoch) return;
        syncPostHogUser(targetUid, alias);
      });
      identityQueueRef.current = queued.then(() => undefined, () => undefined);
    };
    const knownIdentityNeedsLogout = !error && setupIdentityRef.current?.isAnonymous != null && needsLogoutRef.current;
    const reset = knownIdentityNeedsLogout || logoutRef.current
      ? runLogout(!alias)
      : Promise.resolve();
    void reset.then(syncAfterReset, () => {});
    return () => { cancelled = true; };
  }, [isReady, isLoading, uid, sessionEpoch, isAnonymous, posthogAliasPrevious, logoutRetryCount, error, syncPostHogUser, runLogout]);

  // Once RevenueCat is configured and the journal uid is known, alias the
  // RevenueCat customer to the uid so webhook app_user_id == our user id.
  useEffect(() => {
    // Skip when bootstrap failed (error set) — Purchases isn't configured, so
    // logIn would throw and only add Sentry noise.
    if (!isReady || isLoading || !uid || error) return;
    let active = true;
    const identitySync = needsLogoutRef.current
      ? runLogout(!posthogAliasPrevious).then(() => runIdentify(uid, posthogAliasPrevious))
      : runIdentify(uid, posthogAliasPrevious);
    identitySync
      .then((info) => {
        if (!active) return;
        if (info) setCustomerInfo(info);
      })
      .catch((e) => {
        Sentry.captureException(e, {
          tags: {
            module: 'revenuecat',
            phase: 'identify',
            operation: 'log_in',
            flow: 'identifyRevenueCatUser',
          },
        });
      });
    return () => { active = false; };
  }, [isReady, isLoading, uid, sessionEpoch, error, posthogAliasPrevious, logoutRetryCount, runIdentify, runLogout]);

  // Sign-out must clear RevenueCat's app user id instead of leaving the previous
  // permanent account cached into the next anonymous bootstrap.
  useEffect(() => {
    const shouldLogout = uid === null
      ? !logoutCompleteRef.current && (identifiedUidRef.current !== null || identifyRef.current !== null || needsLogoutRef.current)
      : needsLogoutRef.current;
    if (!isReady || isLoading || !configuredRef.current || !shouldLogout) return;
    let active = true;
    runLogout(uid === null || !posthogAliasPrevious)
      .then((info) => { if (active && uid === null && desiredUidRef.current === null) setCustomerInfo(info); })
      .catch((e) => {
        Sentry.captureException(e, {
          tags: {
            module: 'revenuecat',
            phase: 'logout',
            operation: 'log_out',
            flow: 'revenuecat.logOut',
          },
        });
        if (active && logoutRetryCount < 3) {
          logoutRetryTimerRef.current = setTimeout(() => setLogoutRetryCount((count) => count + 1), 1000);
        }
      });
    return () => {
      active = false;
      if (logoutRetryTimerRef.current) clearTimeout(logoutRetryTimerRef.current);
    };
  }, [isReady, isLoading, uid, logoutRetryCount, runLogout]);

  // Guarantees the RevenueCat customer is aliased to the app uid before a
  // purchase — so app_user_id on the purchase (and its webhook) is the uid even
  // if the user buys before the identify effect above has finished.
  const ensureIdentityReady = useCallback(async () => {
    if (error) {
      throw new Error('Purchases are unavailable right now. Please try again later.');
    }
    if (!isReady || !configuredRef.current || useJournalStore.getState().isLoading) {
      throw new Error('Purchases are unavailable right now. Please try again later.');
    }
    const expectedSession = useJournalStore.getState();
    if (expectedSession.uid) {
      if (needsLogoutRef.current) await runLogout(!posthogAliasPrevious);
      await runIdentify(expectedSession.uid, posthogAliasPrevious);
    } else if (needsLogoutRef.current || !logoutCompleteRef.current) {
      await runLogout();
    }
    const currentSession = useJournalStore.getState();
    if (currentSession.uid !== expectedSession.uid || currentSession.sessionEpoch !== expectedSession.sessionEpoch) {
      throw new Error('Auth session changed before purchase.');
    }
    const identityReady = expectedSession.uid
      ? desiredUidRef.current === expectedSession.uid && identifiedUidRef.current === expectedSession.uid
      : desiredUidRef.current === null && logoutCompleteRef.current;
    if (!identityReady) throw new Error('RevenueCat identity is not ready.');
    return expectedSession;
  }, [error, isReady, posthogAliasPrevious, runIdentify, runLogout]);

  const purchaseInCurrentSession = useCallback(async (purchase: () => Promise<CustomerInfo>) => {
    const requestedSession = await ensureIdentityReady();
    const operation = identityQueueRef.current.then(async () => {
      const currentSession = useJournalStore.getState();
      if (currentSession.uid !== requestedSession.uid || currentSession.sessionEpoch !== requestedSession.sessionEpoch) {
        throw new Error('Auth session changed before purchase.');
      }
      const identityReady = requestedSession.uid
        ? desiredUidRef.current === requestedSession.uid && identifiedUidRef.current === requestedSession.uid
        : desiredUidRef.current === null && logoutCompleteRef.current;
      if (!identityReady) throw new Error('RevenueCat identity is not ready.');
      const info = await purchase();
      const sessionAfterPurchase = useJournalStore.getState();
      if (sessionAfterPurchase.uid !== requestedSession.uid || sessionAfterPurchase.sessionEpoch !== requestedSession.sessionEpoch) {
        throw new Error('Auth session changed during purchase.');
      }
      return info;
    });
    identityQueueRef.current = operation.then(() => undefined, () => undefined);
    const info = await operation;
    const currentSession = useJournalStore.getState();
    if (currentSession.uid !== requestedSession.uid || currentSession.sessionEpoch !== requestedSession.sessionEpoch) {
      throw new Error('Auth session changed during purchase.');
    }
    setCustomerInfo(info);
    return info;
  }, [ensureIdentityReady]);

  const isPro = hasActiveEntitlement(customerInfo);

  // The one refresh path. `invalidateCache` makes the SDK fetch rather than answer from its cache,
  // which it otherwise keeps for minutes.
  const fetchCustomerInfo = useCallback(async (invalidateCache: boolean): Promise<CustomerInfo> => {
    const requestSession = useJournalStore.getState();
    const requestGeneration = identityGenerationRef.current;
    let discarded = false;
    const isRequestCurrent = () => {
      const currentSession = useJournalStore.getState();
      const sessionChanged = currentSession.uid !== requestSession.uid
        || currentSession.sessionEpoch !== requestSession.sessionEpoch
        || identityGenerationRef.current !== requestGeneration;
      const sdkIdentityChanged = requestSession.uid === null
        ? identifiedUidRef.current !== null || !logoutCompleteRef.current
        : identifiedUidRef.current !== requestSession.uid;
      return !currentSession.isLoading && !sessionChanged && !sdkIdentityChanged;
    };
    const operation = identityQueueRef.current.then(async () => {
      if (!isRequestCurrent()) {
        discarded = true;
        throw new Error('RevenueCat identity changed while customer info was refreshing.');
      }
      if (invalidateCache) await Purchases.invalidateCustomerInfoCache();
      if (!isRequestCurrent()) {
        discarded = true;
        throw new Error('RevenueCat identity changed while customer info was refreshing.');
      }
      const info = await Purchases.getCustomerInfo();
      if (!isRequestCurrent()) {
        discarded = true;
        throw new Error('RevenueCat identity changed while customer info was refreshing.');
      }
      setCustomerInfo(info);
      return info;
    });
    identityQueueRef.current = operation.then(() => undefined, () => undefined);
    try {
      return await operation;
    } catch (e) {
      if (!discarded) {
        Sentry.captureException(e, {
          tags: {
            module: 'revenuecat',
            phase: 'refresh',
            operation: 'get_customer_info',
            flow: invalidateCache ? 'refreshEntitlement' : 'refreshCustomerInfo',
          },
        });
      }
      throw e;
    }
  }, []);

  const refreshCustomerInfo = useCallback(() => fetchCustomerInfo(false), [fetchCustomerInfo]);

  const refreshEntitlement = useCallback(async (): Promise<boolean> => {
    // Fast-fail like restorePurchases: with bootstrap failed the SDK isn't configured, and every
    // call into it would only add a deep error to Sentry. The caller falls back to `isPro`.
    if (error) {
      throw new Error('Purchases are unavailable right now. Please try again later.');
    }
    return hasActiveEntitlement(await fetchCustomerInfo(true));
  }, [error, fetchCustomerInfo]);

  const purchasePackage = useCallback(async (pkg: PurchasesPackage, onReachStore?: () => void) => {
    try {
      return await purchaseInCurrentSession(async () => {
        onReachStore?.();
        return (await Purchases.purchasePackage(pkg)).customerInfo;
      });
    } catch (e) {
      // Skip Sentry for user cancellations and for the expected "unavailable"
      // error when bootstrap already failed (avoids low-signal noise per attempt).
      if (!isPurchaseUserCancelled(e) && !error) {
        Sentry.captureException(e, buildPurchaseFailureContext(e, 'purchase_package', {
          productId: pkg.product.identifier,
          packageIdentifier: pkg.identifier,
        }));
      }
      throw e;
    }
  }, [purchaseInCurrentSession, error]);

  const purchaseProduct = useCallback(async (product: PurchasesStoreProduct, onReachStore?: () => void) => {
    try {
      return await purchaseInCurrentSession(async () => {
        onReachStore?.();
        return (await Purchases.purchaseStoreProduct(product)).customerInfo;
      });
    } catch (e) {
      if (!isPurchaseUserCancelled(e) && !error) {
        Sentry.captureException(e, buildPurchaseFailureContext(e, 'purchase_product', {
          productId: product.identifier,
        }));
      }
      throw e;
    }
  }, [purchaseInCurrentSession, error]);

  const restorePurchases = useCallback(async () => {
    let discarded = false;
    try {
      const requestedSession = await ensureIdentityReady();
      const operation = identityQueueRef.current.then(async () => {
        const currentSession = useJournalStore.getState();
        if (currentSession.uid !== requestedSession.uid || currentSession.sessionEpoch !== requestedSession.sessionEpoch) {
          discarded = true;
          throw new Error('Auth session changed before restoring purchases.');
        }
        const ready = requestedSession.uid
          ? desiredUidRef.current === requestedSession.uid && identifiedUidRef.current === requestedSession.uid
          : desiredUidRef.current === null && logoutCompleteRef.current;
        if (!ready) {
          discarded = true;
          throw new Error('RevenueCat identity is not ready.');
        }
        const info = await Purchases.restorePurchases();
        const sessionAfterRestore = useJournalStore.getState();
        if (sessionAfterRestore.uid !== requestedSession.uid || sessionAfterRestore.sessionEpoch !== requestedSession.sessionEpoch) {
          discarded = true;
          throw new Error('Auth session changed during purchase restore.');
        }
        return info;
      });
      identityQueueRef.current = operation.then(() => undefined, () => undefined);
      const info = await operation;
      const currentSession = useJournalStore.getState();
      if (currentSession.uid !== requestedSession.uid || currentSession.sessionEpoch !== requestedSession.sessionEpoch) {
        discarded = true;
        throw new Error('Auth session changed during purchase restore.');
      }
      setCustomerInfo(info); return info;
    } catch (e) {
      if (!discarded && !isIntentionalIdentityGuard(e)) {
        Sentry.captureException(e, buildPurchaseFailureContext(e, 'restore_purchases'));
      }
      throw e;
    }
  }, [ensureIdentityReady]);

  // The anonymous-claim path: after a journal claim switches the account, force RevenueCat
  // to re-sync purchases under the new app user id. Queued behind identity work so a late
  // logIn cannot switch identity mid-sync, and time-boxed so a stuck SDK call cannot hang
  // the claim forever.
  const syncPurchases = useCallback((targetUid?: string) => {
    const syncSession = useJournalStore.getState();
    const syncUid = targetUid ?? syncSession.uid;
    if (syncUid !== syncSession.uid) {
      return Promise.reject(new Error('Auth session changed before RevenueCat purchase sync.'));
    }
    const sessionIsCurrent = () => {
      const currentSession = useJournalStore.getState();
      return currentSession.uid === syncSession.uid && currentSession.sessionEpoch === syncSession.sessionEpoch;
    };
    if (syncUid) desiredUidRef.current = syncUid;
    const sdkOperation = identityQueueRef.current.then(async () => {
      if (error) throw new Error('Purchases are unavailable right now. Please try again later.');
      if (!sessionIsCurrent()) throw new Error('Auth session changed before RevenueCat purchase sync.');
      if (syncUid) await identifyNow(syncUid);
      if (!sessionIsCurrent()) throw new Error('Auth session changed before RevenueCat purchase sync.');
      if (syncUid && desiredUidRef.current !== syncUid) {
        throw new Error('RevenueCat identity changed before purchase sync.');
      }
      await Purchases.syncPurchases();
      const info = await Purchases.getCustomerInfo();
      if (!sessionIsCurrent()) throw new Error('Auth session changed during RevenueCat purchase sync.');
      return info;
    });
    const bounded = withTimeout(sdkOperation, SYNC_PURCHASES_TIMEOUT_MS, 'RevenueCat purchase sync timed out')
      .catch((syncError) => {
        identifiedUidRef.current = null;
        throw syncError;
      });
    // A timeout bounds the caller, not the native SDK operation; keep later identity
    // changes queued until that operation has actually settled.
    identityQueueRef.current = sdkOperation.then(() => undefined, () => undefined);
    void sdkOperation.then(() => {
      const desiredUid = desiredUidRef.current;
      if (desiredUid && desiredUid !== syncUid) {
        identifiedUidRef.current = null;
        void lateIdentifyRef.current(desiredUid).catch(() => {});
      }
    }, () => {});
    const operation = bounded
      .then((info) => {
        if (!sessionIsCurrent()) {
          throw new Error('Auth session changed during RevenueCat purchase sync.');
        }
        if ((syncUid ?? null) !== desiredUidRef.current) return info;
        setCustomerInfo(info);
        if (!info.entitlements.active[ENTITLEMENT_ID]?.isActive) {
          Sentry.captureMessage('RevenueCat purchase sync returned no active entitlement', {
            level: 'info',
            tags: { module: 'revenuecat', phase: 'sync', operation: 'sync_purchases' },
          });
        }
        return info;
      })
      .catch((e) => {
        if (!isIntentionalIdentityGuard(e)) {
          Sentry.captureException(e, {
            tags: {
              module: 'revenuecat',
              phase: 'sync',
              operation: 'sync_purchases',
              flow: 'syncPurchasesAfterAnonymousClaim',
            },
          });
        }
        // A failed or timed-out post-claim sync can leave the previous customer's cached
        // entitlement visible even after identity setup succeeded. Drop it while this is
        // still the desired account; a newer account owns its own cache.
        if (syncUid && desiredUidRef.current === syncUid && sessionIsCurrent()) {
          setCustomerInfo(null);
        }
        throw e;
      });
    return operation;
  }, [error, identifyNow]);

  return (
    <RCContext.Provider value={{ customerInfo, isPro, isReady, error, offerings, activeProducts, productsUnavailable, productsUnavailableReason, retryLoadProducts, loadProductsIfUnavailable, refreshCustomerInfo, refreshEntitlement, syncPurchases, purchasePackage, purchaseProduct, restorePurchases }}>
      {children}
    </RCContext.Provider>
  );
}

export function useRevenueCat(): RCContextValue {
  const ctx = useContext(RCContext);
  if (!ctx) throw new Error('useRevenueCat must be used within RevenueCatProvider');
  return ctx;
}
