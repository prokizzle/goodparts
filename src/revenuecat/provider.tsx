import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import * as Sentry from '@sentry/react-native';
import Purchases, { CustomerInfo, PurchasesPackage, PurchasesStoreProduct } from 'react-native-purchases';
import { addAppBreadcrumb } from '../services/sentry';
import { configureRevenueCat, identifyRevenueCatUser, ENTITLEMENT_ID } from './config';
import { isPurchaseUserCancelled, isBillingNotAllowedError, isRevenueCatConfigurationError } from './errors';
import { loadPaywallProducts, hasPurchasableContent, nextProductRetryDelay } from './loadPaywallProducts';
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
  /** Restarts the product-load retry cycle (e.g. from the paywall's Try Again). */
  retryLoadProducts: () => void;
  refreshCustomerInfo: () => Promise<CustomerInfo>;
  purchasePackage: (pkg: PurchasesPackage) => Promise<CustomerInfo>;
  purchaseProduct: (product: PurchasesStoreProduct) => Promise<CustomerInfo>;
  restorePurchases: () => Promise<CustomerInfo>;
}

const RCContext = createContext<RCContextValue | null>(null);

export function RevenueCatProvider({ children }: { children: React.ReactNode }) {
  const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null);
  const [offerings, setOfferings] = useState<PurchasesPackage[] | null>(null);
  const [activeProducts, setActiveProducts] = useState<PurchasesStoreProduct[] | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [productsUnavailable, setProductsUnavailable] = useState(false);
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
      setProductsUnavailable(false);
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
        runProductLoad(attempt + 1, gen).catch(() => {});
      }, delay);
      return;
    }
    setProductsUnavailable(true);
    addAppBreadcrumb('purchases', 'RevenueCat products unavailable after retries', { error: result.error ?? 'empty' }, 'warning');
    // One capture at exhaustion (not per attempt) so a store outage or
    // misconfiguration is visible in Sentry without per-retry noise.
    Sentry.captureMessage('RevenueCat offerings unavailable after retries', {
      level: 'warning',
      tags: { module: 'revenuecat', phase: 'bootstrap', operation: 'load_products', flow: 'revenuecat' },
      extra: { error: result.error },
    });
  }, []);

  // Starts a fresh load cycle: invalidates any in-flight cycle via the
  // generation bump, cancels the live timer, and begins at attempt 0.
  const retryLoadProducts = useCallback(() => {
    loadGenRef.current += 1;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setProductsUnavailable(false);
    runProductLoad(0, loadGenRef.current).catch(() => {});
  }, [runProductLoad]);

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
          addAppBreadcrumb('purchases', 'RevenueCat not configured in dev (no products) — not reported', undefined, 'info');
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

  const isPro = customerInfo?.entitlements.active[ENTITLEMENT_ID]?.isActive ?? false;

  const refreshCustomerInfo = useCallback(async (): Promise<CustomerInfo> => {
    try {
      const info = await Purchases.getCustomerInfo();
      setCustomerInfo(info);
      return info;
    } catch (e) {
      Sentry.captureException(e, {
        tags: {
          module: 'revenuecat',
          phase: 'refresh',
          operation: 'get_customer_info',
          flow: 'refreshCustomerInfo',
        },
      });
      throw e;
    }
  }, []);

  const purchasePackage = useCallback(async (pkg: PurchasesPackage) => {
    try {
      await ensureIdentified();
      const { customerInfo: info } = await Purchases.purchasePackage(pkg);
      setCustomerInfo(info); return info;
    } catch (e) {
      // Skip Sentry for user cancellations and for the expected "unavailable"
      // error when bootstrap already failed (avoids low-signal noise per attempt).
      if (!isPurchaseUserCancelled(e) && !error) {
        Sentry.captureException(e, {
          tags: {
            module: 'revenuecat',
            phase: 'purchase',
            operation: 'purchase_package',
            flow: 'purchasePackage',
          },
        });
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
        Sentry.captureException(e, {
          tags: {
            module: 'revenuecat',
            phase: 'purchase',
            operation: 'purchase_product',
            flow: 'purchaseProduct',
          },
        });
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
      Sentry.captureException(e, {
        tags: {
          module: 'revenuecat',
          phase: 'restore',
          operation: 'restore_purchases',
          flow: 'restorePurchasesRevenueCat',
        },
      });
      throw e;
    }
  }, [error]);

  return (
    <RCContext.Provider value={{ customerInfo, isPro, isReady, error, offerings, activeProducts, productsUnavailable, retryLoadProducts, refreshCustomerInfo, purchasePackage, purchaseProduct, restorePurchases }}>
      {children}
    </RCContext.Provider>
  );
}

export function useRevenueCat(): RCContextValue {
  const ctx = useContext(RCContext);
  if (!ctx) throw new Error('useRevenueCat must be used within RevenueCatProvider');
  return ctx;
}
