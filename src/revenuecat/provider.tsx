import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import * as Sentry from '@sentry/react-native';
import Purchases, { CustomerInfo, PurchasesPackage, PurchasesStoreProduct } from 'react-native-purchases';
import { addAppBreadcrumb } from '../services/sentry';
import { configureRevenueCat, identifyRevenueCatUser, ENTITLEMENT_ID, PRODUCT_IDS } from './config';
import { isPurchaseUserCancelled, isBillingNotAllowedError } from './errors';
import { useJournalStore } from '../store/journalStore';

interface RCContextValue {
  customerInfo: CustomerInfo | null;
  isPro: boolean;
  isReady: boolean;
  /** Set when RevenueCat failed to configure; purchases are unavailable. */
  error: string | null;
  offerings: PurchasesPackage[] | null;
  activeProducts: PurchasesStoreProduct[] | null;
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
  const uid = useJournalStore((s) => s.uid);
  const identifiedUidRef = useRef<string | null>(null);
  const identifyRef = useRef<{ uid: string; promise: Promise<CustomerInfo> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const setup = async () => {
      try {
        configureRevenueCat();
        const info = await Purchases.getCustomerInfo();
        if (cancelled) return;
        setCustomerInfo(info);
        const allOfferings = await Purchases.getOfferings();
        if (cancelled) return;
        if (allOfferings.current) {
          setOfferings(allOfferings.current.availablePackages);
        } else if (__DEV__) {
          console.warn('No current RevenueCat offering configured');
        }
        const products = await Purchases.getProducts([PRODUCT_IDS.annual, PRODUCT_IDS.monthly]);
        if (cancelled) return;
        setActiveProducts(products);
        addAppBreadcrumb('purchases', 'RevenueCat configured', {
          hasOffering: Boolean(allOfferings.current),
          packageCount: allOfferings.current?.availablePackages.length ?? 0,
        });
      } catch (e) {
        if (isBillingNotAllowedError(e)) {
          addAppBreadcrumb('purchases', 'RevenueCat unavailable: billing not supported on this device', undefined, 'info');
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
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setIsReady(true);
      }
    };
    setup();
    return () => { cancelled = true; };
  }, []);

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
  }, []);

  return (
    <RCContext.Provider value={{ customerInfo, isPro, isReady, error, offerings, activeProducts, refreshCustomerInfo, purchasePackage, purchaseProduct, restorePurchases }}>
      {children}
    </RCContext.Provider>
  );
}

export function useRevenueCat(): RCContextValue {
  const ctx = useContext(RCContext);
  if (!ctx) throw new Error('useRevenueCat must be used within RevenueCatProvider');
  return ctx;
}
