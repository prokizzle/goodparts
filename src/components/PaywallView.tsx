import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRevenueCat } from '../revenuecat/provider';
import { ENTITLEMENT_ID } from '../revenuecat/config';
import { isPurchaseUserCancelled } from '../revenuecat/errors';
import { paywallBillingTerms } from '../revenuecat/storeCopy';
import { useAnnualTrialOffer } from '../revenuecat/useAnnualTrialOffer';
import { createLinkTaps } from '../services/openExternalLink';
import { entitlementProductIdentifier, paywallItemProductIdentifier } from '../services/funnelEventProps';
import {
  trackPaywallViewed,
  trackPurchaseCompleted,
  trackPurchaseRestored,
  trackPurchaseStarted,
} from '../services/funnelMetrics';
import type { PaywallSource } from '../services/posthogEvents';
import { useTheme } from '../theme/ThemeContext';
import { PRO_FEATURES, productsUnavailableMessage } from './paywallCopy';
import { REVEAL_QUESTION_LEAD, paywallRevealBlock } from './paywall/trialRevealCopy';
import type { TrialReveal } from '../services/trialReveal';
import { PaywallFeatureRow } from './paywall/PaywallFeatureRow';
import { PaywallCTAButton } from './paywall/PaywallCTAButton';
import { paywallSubheadline, trialPlanLine } from './paywall/trialOfferCopy';
import {
  sortPlansForDisplay,
  isRecommendedPlan,
  formatPlanPrice,
  formatPlanPriceDetail,
} from './paywall/paywallPlanDisplay';
import { GoodPartsIcon } from './GoodPartsIcon';
import { InlineError } from './primitives/InlineError';
import { SkeletonCards } from './primitives/Skeleton';
import { makeStyles } from './PaywallView.styles';
import { HitTarget, Spacing, hitSlopToReach } from '../design-tokens/spacing';
import { ActiveOpacity } from '../design-tokens/interaction';
import { modalTopInset, type ModalPresentation } from './primitives/modalTopInset';

const CLOSE_SLOP = hitSlopToReach(32, 32);
const RESTORE_SLOP = hitSlopToReach(74, 24);
// Footer links: text width is comfortably past HitTarget, so pass HitTarget for
// width — horizontal slop must stay 0 or the two links (20pt apart) would
// overlap each other's hit rects.
const FOOTER_LINK_SLOP = hitSlopToReach(HitTarget, 16);

// Shown next to the control that failed, not in a system Alert.
export const PURCHASE_FAILED = 'Purchase could not be completed. Please try again.';
export const RESTORE_NONE = 'No active subscription was found to restore.';
export const RESTORE_FAILED = 'Restore could not be completed. Please try again.';
export const LINK_FAILED = "Couldn't open link. Please try again, or visit feelingmindful.com.";
/** Placeholder cards while plans load: the usual monthly + annual pair. */
const PLAN_SKELETON_COUNT = 2;

interface PaywallViewProps {
  onDismiss: () => void;
  /**
   * How the Modal around it is presented. Settings uses a page sheet, which on iOS starts below
   * the status bar; the recording flow uses full screen (goodparts-acg).
   */
  presentation?: ModalPresentation;
  /** What opened the sheet, for the funnel's `paywall_viewed` (GOO-776). */
  source: PaywallSource;
  /**
   * The user's own map, for a trial-ending opening (GOO-1150). Shown above the offer only when
   * `source` is `trial_gate` and the reveal is eligible; otherwise the screen is today's.
   */
  reveal?: TrialReveal | null;
}

export function PaywallView({ onDismiss, source, reveal, presentation = 'fullScreen' }: PaywallViewProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const { offerings, purchasePackage, purchaseProduct, activeProducts, restorePurchases, isReady, error, productsUnavailable, productsUnavailableReason, retryLoadProducts, loadProductsIfUnavailable } = useRevenueCat();
  const [purchasing, setPurchasing] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkTaps] = useState(() => createLinkTaps());
  const insets = useSafeAreaInsets();
  const products = offerings || [];
  const revealBlock = paywallRevealBlock(source, reveal);
  // The store products behind the plans, held stable so the trial check runs once per catalog.
  const storeProducts = useMemo(
    () => (offerings?.length ? offerings.map((pkg: any) => pkg.product) : activeProducts ?? []),
    [offerings, activeProducts],
  );
  // Only once the store says this account can start it (goodparts-7sf; Android goodparts-91h).
  const trialOffer = useAnnualTrialOffer(Platform.OS, storeProducts);

  // The launch cycle gives up minutes after boot, often long before anyone opens
  // this sheet. Opening it is a fresh reason to look again, so the provider starts
  // a new cycle, but only if the last one ended with nothing to sell (GOO-513).
  // The reason and Try Again stay on screen while it looks.
  useEffect(() => {
    loadProductsIfUnavailable();
  }, [loadProductsIfUnavailable]);

  // No link outcome is written after the sheet closes.
  useEffect(() => linkTaps.cancel, [linkTaps]);

  // One `paywall_viewed` per showing: the hosts mount this sheet only while it is visible.
  const viewCountedRef = useRef(false);
  useEffect(() => {
    if (viewCountedRef.current) return;
    viewCountedRef.current = true;
    trackPaywallViewed(source);
  }, [source]);

  // Synchronous, unlike `purchasing`: a second tap in the same frame must not start a second
  // purchase, nor count one.
  const purchasingRef = useRef(false);
  const handlePurchase = async (item: any) => {
    if (purchasingRef.current) return;
    purchasingRef.current = true;
    setPurchasing(true);
    setPurchaseError(null);
    const productIdentifier = paywallItemProductIdentifier(item);
    // Counted by the provider once its preflight checks pass, not on the tap: a local refusal
    // never reached RevenueCat.
    const reachedStore = () => trackPurchaseStarted(productIdentifier);
    try {
      const info = item.packageType
        ? await purchasePackage(item, reachedStore)
        : await purchaseProduct(item, reachedStore);
      // Completed only with the entitlement live: never on a cancel or an error (both throw).
      if (info?.entitlements?.active?.[ENTITLEMENT_ID]) trackPurchaseCompleted(productIdentifier);
      onDismiss();
    } catch (e: any) {
      if (!isPurchaseUserCancelled(e)) setPurchaseError(PURCHASE_FAILED);
    } finally {
      purchasingRef.current = false;
      setPurchasing(false);
    }
  };

  // In-app browser first, then the system browser (GOO-587). openExternalLink never
  // rejects; 'failed' means both refused, and the message goes under the links. A tap that a
  // later tap superseded stays quiet: its failure can land after the later tap opened a page.
  const openLink = (url: string) => {
    setLinkError(null);
    void linkTaps.open(url).then((outcome) => {
      if (outcome === 'failed') setLinkError(LINK_FAILED);
    });
  };

  // Synchronous, as purchasingRef: a second tap must not start a second restore, nor count one.
  const restoringRef = useRef(false);
  const handleRestore = async () => {
    if (restoringRef.current) return;
    restoringRef.current = true;
    setRestoreNotice(null);
    try {
      const info = await restorePurchases();
      const restored = info.entitlements.active[ENTITLEMENT_ID];
      if (restored) {
        trackPurchaseRestored(entitlementProductIdentifier(restored));
        onDismiss();
      } else setRestoreNotice(RESTORE_NONE);
    } catch { setRestoreNotice(RESTORE_FAILED); } finally {
      restoringRef.current = false;
    }
  };

  const renderPlans = (plans: any[], keyOf: (p: any) => string, productOf: (p: any) => any) => (
    <View style={styles.productList}>
      {sortPlansForDisplay(plans, keyOf).map((p: any) => {
        const typeKey = keyOf(p);
        const product = productOf(p);
        return (
          <PaywallCTAButton
            key={p.identifier}
            identifier={p.identifier}
            packageType={p.packageType}
            priceString={formatPlanPrice(product.priceString, typeKey, product.subscriptionPeriod ?? null)}
            priceDetail={formatPlanPriceDetail(typeKey, product.pricePerMonthString ?? null)}
            trialLine={trialOffer && trialOffer.productIdentifier === product.identifier ? trialPlanLine(trialOffer.priceString) : null}
            recommended={isRecommendedPlan(typeKey)}
            purchasing={purchasing}
            onPress={() => handlePurchase(p)}
          />
        );
      })}
      {purchaseError ? <InlineError message={purchaseError} /> : null}
    </View>
  );

  const planSkeletons = <SkeletonCards count={PLAN_SKELETON_COUNT} lines={2} style={styles.productList} />;

  return (
    <View style={styles.root}>
      <View style={{ height: modalTopInset(insets.top, presentation) }} />
      <View style={styles.header}>
        <TouchableOpacity activeOpacity={ActiveOpacity}
          onPress={onDismiss}
          style={styles.closeBtn}
          hitSlop={CLOSE_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Close paywall"
        >
          <GoodPartsIcon name="close" size={16} color={colors.textSecondary} />
        </TouchableOpacity>
        <View style={styles.headerSpacer} />
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={handleRestore} style={styles.restoreBtn} hitSlop={RESTORE_SLOP} accessibilityRole="button">
          <Text style={styles.restoreText}>Restore</Text>
        </TouchableOpacity>
      </View>
      {restoreNotice ? <InlineError message={restoreNotice} style={styles.restoreNotice} /> : null}
      <ScrollView style={styles.body} contentContainerStyle={[styles.bodyContent, { paddingBottom: Spacing.xxxl + insets.bottom }]}>
        {revealBlock ? (
          // One group for VoiceOver and TalkBack, read before the offer. Nothing in it is tappable.
          <View accessible accessibilityLabel={revealBlock.accessibilityLabel} style={styles.reveal} testID="paywall-reveal">
            <Text style={[type.body, styles.revealText]}>{revealBlock.partsLine}</Text>
            {revealBlock.question ? (
              <>
                <Text style={[type.body, styles.revealText]}>{REVEAL_QUESTION_LEAD}</Text>
                <Text style={[type.body, styles.revealQuestion]}>{revealBlock.question}</Text>
              </>
            ) : null}
            {revealBlock.staysReadableLine ? (
              <Text style={[type.caption, styles.revealStays]}>{revealBlock.staysReadableLine}</Text>
            ) : null}
          </View>
        ) : null}
        {/* GOO-438: ' Pro' stays on `accent` — this heading renders the product
            wordmark ("GoodParts Pro"), a logotype under WCAG 1.4.3's brand-name
            exemption, same as the SplashScreen wordmark. Do not "re-fix". It is
            also the one non-primary hue on this sheet: every interactive
            emphasis (CTA fill, recommended border, Restore, Try Again) is primary. */}
        <Text style={[type.display, { color: colors.textPrimary }]}>GoodParts<Text style={{ color: colors.accent }}> Pro</Text></Text>
        <Text style={[type.subheadline, styles.subheadline]}>
          {paywallSubheadline(trialOffer !== null)}
        </Text>
        <View style={styles.featureList}>
          {PRO_FEATURES.map((f) => <PaywallFeatureRow key={f} label={f} />)}
        </View>
        {!isReady ? (
          planSkeletons
        ) : products.length > 0 ? (
          renderPlans(products, (pkg: any) => pkg.packageType ?? pkg.identifier, (pkg: any) => pkg.product)
        ) : activeProducts && activeProducts.length > 0 ? (
          renderPlans(activeProducts, (p: any) => p.identifier, (p: any) => p)
        ) : error ? (
          <Text style={[type.caption, styles.unavailable]}>
            Purchases aren't available right now. Please try again later.
          </Text>
        ) : productsUnavailable ? (
          <View style={styles.retryBlock}>
            <Text style={[type.caption, styles.centeredCaption]}>
              {productsUnavailableMessage(productsUnavailableReason)}
            </Text>
            <TouchableOpacity activeOpacity={ActiveOpacity} onPress={retryLoadProducts} accessibilityRole="button" style={styles.retryBtn}>
              <Text style={styles.restoreText}>Try Again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          planSkeletons
        )}
        <Text style={[type.caption, styles.terms]}>
          {paywallBillingTerms(Platform.OS, trialOffer?.priceString ?? null)}
        </Text>
        <View style={styles.links}>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => openLink('https://goodparts.ai/privacy')}
            accessibilityRole="link"
            hitSlop={FOOTER_LINK_SLOP}
          >
            <Text style={[type.caption, styles.linkText]}>
              Privacy Policy
            </Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => openLink('https://feelingmindful.com/apps/good-parts/terms')}
            accessibilityRole="link"
            hitSlop={FOOTER_LINK_SLOP}
          >
            <Text style={[type.caption, styles.linkText]}>
              Terms of Use
            </Text>
          </TouchableOpacity>
        </View>
        {linkError ? <InlineError message={linkError} style={styles.inlineError} /> : null}
      </ScrollView>
    </View>
  );
}
