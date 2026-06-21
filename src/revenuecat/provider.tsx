import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import * as Sentry from '@sentry/react-native';
import Purchases, { CustomerInfo, PurchasesPackage, PurchasesStoreProduct } from 'react-native-purchases';
import { addAppBreadcrumb } from '../services/sentry';
import { configureRevenueCat, identifyRevenueCatUser, ENTITLEMENT_ID, PRODUCT_IDS } from './config';
import { isPurchaseUserCancelled } from './errors';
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
        const products = await Purchases.getProducts([PRODUCT_IDS.lifetime, PRODUCT_IDS.annual, PRODUCT_IDS.monthly]);
        if (cancelled) return;
        setActiveProducts(products);
        addAppBreadcrumb('purchases', 'RevenueCat configured', {
          hasOffering: Boolean(allOfferings.current),
          packageCount: allOfferings.current?.availablePackages.length ?? 0,
        });
      } catch (e) {
        addAppBreadcrumb('purchases', 'RevenueCat bootstrap failed', undefined, 'warning');
        Sentry.captureException(e, {
          tags: {
            module: 'revenuecat',
            phase: 'bootstrap',
            operation: 'provider_setup',
            flow: 'revenuecat',
          },
        });
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setIsReady(true);
      }
    };
    setup();
    return () => { cancelled = true; };
  }, []);

  // Once RevenueCat is configured and the Firebase uid is known, alias the
  // RevenueCat customer to the uid so webhook app_user_id == our user id.
  useEffect(() => {
    // Skip when bootstrap failed (error set) — Purchases isn't configured, so
    // logIn would throw and only add Sentry noise.
    if (!isReady || !uid || error) return;
    let active = true;
    identifyRevenueCatUser(uid)
      .then(() => { identifiedUidRef.current = uid; return Purchases.getCustomerInfo(); })
      .then((info) => { if (active) setCustomerInfo(info); })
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
  }, [isReady, uid, error]);

  // Guarantees the RevenueCat customer is aliased to the Firebase uid before a
  // purchase — so app_user_id on the purchase (and its webhook) is the uid even
  // if the user buys before the identify effect above has finished.
  const ensureIdentified = useCallback(async () => {
    // RevenueCat bootstrap failed → not configured; fail fast instead of letting
    // logIn / the purchase throw a deep SDK error.
    if (error) {
      throw new Error('Purchases are unavailable right now. Please try again later.');
    }
    if (uid && identifiedUidRef.current !== uid) {
      await identifyRevenueCatUser(uid);
      identifiedUidRef.current = uid;
    }
  }, [uid, error]);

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
      if (!isPurchaseUserCancelled(e)) {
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
  }, [ensureIdentified]);

  const purchaseProduct = useCallback(async (product: PurchasesStoreProduct) => {
    try {
      await ensureIdentified();
      const { customerInfo: info } = await Purchases.purchaseStoreProduct(product);
      setCustomerInfo(info); return info;
    } catch (e) {
      if (!isPurchaseUserCancelled(e)) {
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
  }, [ensureIdentified]);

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
