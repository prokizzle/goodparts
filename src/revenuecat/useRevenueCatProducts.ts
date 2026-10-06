import { useCallback, useEffect, useRef, useState } from 'react';
import * as Sentry from '@sentry/react-native';
import Purchases from 'react-native-purchases';
import { addAppBreadcrumb } from '../services/sentry';
import { toError } from '../utils/errors';
import {
  hasPurchasableContent,
  loadPaywallProducts,
  nextProductRetryDelay,
  PAYWALL_PRODUCT_IDS,
} from './loadPaywallProducts';
import type { PaywallProductsResult } from './loadPaywallProducts';
import {
  buildProductLoadReport,
  classifyProductLoadFailure,
  failureSide,
  productsUnavailableReason as reasonForFailure,
  readStorefrontCountry,
} from './productLoadReport';
import type { ProductsUnavailableReason } from './productLoadReport';

/** Whether the current catalog load cycle is idle, running, complete or exhausted. */
type ProductCycleState = 'idle' | 'loading' | 'loaded' | 'unavailable';

// Capture once at exhaustion, not once per attempt. The storefront read is guarded and time-boxed.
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

export function useRevenueCatProducts() {
  const [offerings, setOfferings] = useState<Awaited<ReturnType<typeof loadPaywallProducts>>['offerings']>(null);
  const [activeProducts, setActiveProducts] = useState<Awaited<ReturnType<typeof loadPaywallProducts>>['products']>(null);
  const [productsUnavailable, setProductsUnavailable] = useState(false);
  const [productsUnavailableReason, setProductsUnavailableReason] = useState<ProductsUnavailableReason | null>(null);
  const cancelledRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A new cycle invalidates in-flight loads and timers from the previous one.
  const loadGenRef = useRef(0);
  // A ref makes two paywall opens in one tick start at most one cycle.
  const productCycleRef = useRef<ProductCycleState>('idle');

  const markProductsUnavailable = useCallback((reason: ProductsUnavailableReason) => {
    productCycleRef.current = 'unavailable';
    setProductsUnavailable(true);
    setProductsUnavailableReason(reason);
  }, []);

  const settleThrownCycle = useCallback((e: unknown, gen: number, flow: string) => {
    Sentry.captureException(toError(e), {
      tags: { module: 'revenuecat', operation: 'load_products', flow },
    });
    if (cancelledRef.current || gen !== loadGenRef.current) return;
    markProductsUnavailable('unknown');
  }, [markProductsUnavailable]);

  const runProductLoad = useCallback(async (attempt: number, gen: number) => {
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

  const retryLoadProducts = useCallback(() => startProductCycle(false), [startProductCycle]);
  const loadProductsIfUnavailable = useCallback(() => {
    if (productCycleRef.current !== 'unavailable') return;
    startProductCycle(true);
  }, [startProductCycle]);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  return {
    offerings,
    activeProducts,
    productsUnavailable,
    productsUnavailableReason,
    retryLoadProducts,
    loadProductsIfUnavailable,
  };
}
