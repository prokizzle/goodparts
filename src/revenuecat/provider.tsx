import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import * as Sentry from '@sentry/react-native';
import Purchases, { CustomerInfo, PurchasesPackage, PurchasesStoreProduct } from 'react-native-purchases';
import { addAppBreadcrumb } from '../services/sentry';
import { toError } from '../utils/errors';
import { configureRevenueCat, identifyRevenueCatUser, ENTITLEMENT_ID } from './config';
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
import { useJournalStore } from '../store/journalStore';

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
  purchasePackage: (pkg: PurchasesPackage) => Promise<CustomerInfo>;
  purchaseProduct: (product: PurchasesStoreProduct) => Promise<CustomerInfo>;
  restorePurchases: () => Promise<CustomerInfo>;
}

const RCContext = createContext<RCContextValue | null>(null);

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
  const identifiedUidRef = useRef<string | null>(null);
  const identifyRef = useRef<{ uid: string; promise: Promise<CustomerInfo> } | null>(null);
  const cancelledRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    const setup = async () => {
      try {
        configureRevenueCat();
        const info = await Purchases.getCustomerInfo();
        if (cancelledRef.current) return;
        setCustomerInfo(info);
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
        if (!cancelledRef.current) setIsReady(true);
      }
    };
    setup();
    return () => {
      cancelledRef.current = true;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [retryLoadProducts]);

  // Aliases the RevenueCat customer to the Firebase uid, de-duplicated: if a
  // logIn for this uid is already in flight (e.g. the effect and a purchase race),
  // both await the same promise instead of issuing concurrent logIns. Returns the
  // CustomerInfo from logIn (no extra getCustomerInfo round-trip), or null if the
  // uid is already identified.
  const runIdentify = useCallback((targetUid: string): Promise<CustomerInfo | null> => {
    if (identifiedUidRef.current === targetUid) return Promise.resolve(null);
    const inFlight = identifyRef.current;
    if (inFlight && inFlight.uid === targetUid) return inFlight.promise;
    const promise = identifyRevenueCatUser(targetUid)
      .then((info) => { identifiedUidRef.current = targetUid; return info; })
      .finally(() => { if (identifyRef.current?.uid === targetUid) identifyRef.current = null; });
    identifyRef.current = { uid: targetUid, promise };
    return promise;
  }, []);

  // Once RevenueCat is configured and the Firebase uid is known, alias the
  // RevenueCat customer to the uid so webhook app_user_id == our user id.
  useEffect(() => {
    // Skip when bootstrap failed (error set) — Purchases isn't configured, so
    // logIn would throw and only add Sentry noise.
    if (!isReady || !uid || error) return;
    let active = true;
    runIdentify(uid)
      .then((info) => { if (active && info) setCustomerInfo(info); })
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
  }, [isReady, uid, error, runIdentify]);

  // Guarantees the RevenueCat customer is aliased to the Firebase uid before a
  // purchase — so app_user_id on the purchase (and its webhook) is the uid even
  // if the user buys before the identify effect above has finished.
  const ensureIdentified = useCallback(async () => {
    // RevenueCat bootstrap failed → not configured; fail fast instead of letting
    // logIn / the purchase throw a deep SDK error.
    if (error) {
      throw new Error('Purchases are unavailable right now. Please try again later.');
    }
    if (uid) await runIdentify(uid);
  }, [uid, error, runIdentify]);

  const isPro = hasActiveEntitlement(customerInfo);

  // The one refresh path. `invalidateCache` makes the SDK fetch rather than answer from its cache,
  // which it otherwise keeps for minutes.
  const fetchCustomerInfo = useCallback(async (invalidateCache: boolean): Promise<CustomerInfo> => {
    try {
      if (invalidateCache) await Purchases.invalidateCustomerInfoCache();
      const info = await Purchases.getCustomerInfo();
      setCustomerInfo(info);
      return info;
    } catch (e) {
      Sentry.captureException(e, {
        tags: {
          module: 'revenuecat',
          phase: 'refresh',
          operation: 'get_customer_info',
          flow: invalidateCache ? 'refreshEntitlement' : 'refreshCustomerInfo',
        },
      });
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

  const purchasePackage = useCallback(async (pkg: PurchasesPackage) => {
    try {
      await ensureIdentified();
      const { customerInfo: info } = await Purchases.purchasePackage(pkg);
      setCustomerInfo(info); return info;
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
  }, [ensureIdentified, error]);

  const purchaseProduct = useCallback(async (product: PurchasesStoreProduct) => {
    try {
      await ensureIdentified();
      const { customerInfo: info } = await Purchases.purchaseStoreProduct(product);
      setCustomerInfo(info); return info;
    } catch (e) {
      if (!isPurchaseUserCancelled(e) && !error) {
        Sentry.captureException(e, buildPurchaseFailureContext(e, 'purchase_product', {
          productId: product.identifier,
        }));
      }
      throw e;
    }
  }, [ensureIdentified, error]);

  const restorePurchases = useCallback(async () => {
    // Fast-fail like ensureIdentified: with bootstrap failed the SDK isn't
    // configured, so calling into it just produces a deep error + Sentry noise.
    if (error) {
      throw new Error('Purchases are unavailable right now. Please try again later.');
    }
    try {
      const info = await Purchases.restorePurchases();
      setCustomerInfo(info); return info;
    } catch (e) {
      Sentry.captureException(e, buildPurchaseFailureContext(e, 'restore_purchases'));
      throw e;
    }
  }, [error]);

  return (
    <RCContext.Provider value={{ customerInfo, isPro, isReady, error, offerings, activeProducts, productsUnavailable, productsUnavailableReason, retryLoadProducts, loadProductsIfUnavailable, refreshCustomerInfo, refreshEntitlement, purchasePackage, purchaseProduct, restorePurchases }}>
      {children}
    </RCContext.Provider>
  );
}

export function useRevenueCat(): RCContextValue {
  const ctx = useContext(RCContext);
  if (!ctx) throw new Error('useRevenueCat must be used within RevenueCatProvider');
  return ctx;
}
