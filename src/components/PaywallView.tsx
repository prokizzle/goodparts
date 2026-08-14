import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Alert, Linking, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRevenueCat } from '../revenuecat/provider';
import { ENTITLEMENT_ID } from '../revenuecat/config';
import { isPurchaseUserCancelled } from '../revenuecat/errors';
import { useTheme } from '../theme/ThemeContext';
import { PRO_FEATURES } from './paywallCopy';
import { PaywallFeatureRow } from './paywall/PaywallFeatureRow';
import { PaywallCTAButton } from './paywall/PaywallCTAButton';
import {
  sortPlansForDisplay,
  isRecommendedPlan,
  formatPlanPrice,
  formatPlanPriceDetail,
} from './paywall/paywallPlanDisplay';
import { GoodPartsIcon } from './GoodPartsIcon';
import { makeStyles } from './PaywallView.styles';
import { HitTarget, hitSlopToReach } from '../design-tokens/spacing';
import { ActiveOpacity } from '../design-tokens/interaction';

const CLOSE_SLOP = hitSlopToReach(32, 32);
const RESTORE_SLOP = hitSlopToReach(74, 28);
// Footer links: text width is comfortably past HitTarget, so pass HitTarget for
// width — horizontal slop must stay 0 or the two links (20pt apart) would
// overlap each other's hit rects.
const FOOTER_LINK_SLOP = hitSlopToReach(HitTarget, 16);

interface PaywallViewProps { onDismiss: () => void }

export function PaywallView({ onDismiss }: PaywallViewProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const { offerings, purchasePackage, purchaseProduct, activeProducts, restorePurchases, isReady, error, productsUnavailable, retryLoadProducts } = useRevenueCat();
  const [purchasing, setPurchasing] = useState(false);
  const insets = useSafeAreaInsets();
  const products = offerings || [];

  const handlePurchase = async (item: any) => {
    setPurchasing(true);
    try {
      if (item.packageType) { await purchasePackage(item); } else { await purchaseProduct(item); }
      onDismiss();
    } catch (e: any) {
      if (!isPurchaseUserCancelled(e)) Alert.alert('Purchase failed', 'Purchase could not be completed. Please try again.');
    } finally { setPurchasing(false); }
  };

  const openLink = (url: string) => {
    // Handle the openURL promise — a failure (no handler for the scheme, etc.)
    // would otherwise be an unhandled rejection / redbox instead of a message.
    Linking.openURL(url).catch(() =>
      Alert.alert("Couldn't open link", 'Please try again, or visit feelingmindful.com.'),
    );
  };

  const handleRestore = async () => {
    try {
      const info = await restorePurchases();
      if (info.entitlements.active[ENTITLEMENT_ID]) onDismiss();
      else Alert.alert('No purchases found', 'No active subscription was found to restore.');
    } catch { Alert.alert('Restore failed', 'Restore could not be completed. Please try again.'); }
  };

  return (
    <View style={styles.root}>
      <View style={{ height: insets.top }} />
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
        <View style={{ flex: 1 }} />
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={handleRestore} style={styles.restoreBtn} hitSlop={RESTORE_SLOP} accessibilityRole="button">
          <Text style={styles.restoreText}>Restore</Text>
        </TouchableOpacity>
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        {/* GOO-438: ' Pro' stays on `accent` — this heading renders the product
            wordmark ("GoodParts Pro"), a logotype under WCAG 1.4.3's brand-name
            exemption, same as the SplashScreen wordmark. Do not "re-fix". */}
        <Text style={[type.display, { color: colors.textPrimary }]}>GoodParts<Text style={{ color: colors.accent }}> Pro</Text></Text>
        <Text style={[type.subheadline, { marginTop: 8, color: colors.textSecondary, fontStyle: 'normal' }]}>
          Unlimited entries. Keep meeting the parts of you that show up.
        </Text>
        <View style={styles.featureList}>
          {PRO_FEATURES.map((f) => <PaywallFeatureRow key={f} label={f} />)}
        </View>
        {!isReady ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
        ) : products.length > 0 ? (
          <View style={styles.productList}>
            {sortPlansForDisplay(products, (pkg: any) => pkg.packageType ?? pkg.identifier).map((pkg: any) => {
              const typeKey = pkg.packageType ?? pkg.identifier;
              return (
                <PaywallCTAButton
                  key={pkg.identifier}
                  identifier={pkg.identifier}
                  packageType={pkg.packageType}
                  priceString={formatPlanPrice(pkg.product.priceString, typeKey, pkg.product.subscriptionPeriod ?? null)}
                  priceDetail={formatPlanPriceDetail(typeKey, pkg.product.pricePerMonthString ?? null)}
                  recommended={isRecommendedPlan(typeKey)}
                  purchasing={purchasing}
                  onPress={() => handlePurchase(pkg)}
                />
              );
            })}
          </View>
        ) : activeProducts && activeProducts.length > 0 ? (
          <View style={styles.productList}>
            {sortPlansForDisplay(activeProducts, (p: any) => p.identifier).map((p: any) => (
              <PaywallCTAButton
                key={p.identifier}
                identifier={p.identifier}
                priceString={formatPlanPrice(p.priceString, p.identifier, p.subscriptionPeriod ?? null)}
                priceDetail={formatPlanPriceDetail(p.identifier, p.pricePerMonthString ?? null)}
                recommended={isRecommendedPlan(p.identifier)}
                purchasing={purchasing}
                onPress={() => handlePurchase(p)}
              />
            ))}
          </View>
        ) : error ? (
          <Text style={[type.caption, { marginTop: 40, textAlign: 'center', color: colors.textMuted }]}>
            Purchases aren't available right now. Please try again later.
          </Text>
        ) : productsUnavailable ? (
          <View style={{ marginTop: 40, alignItems: 'center', gap: 12 }}>
            <Text style={[type.caption, { textAlign: 'center', color: colors.textMuted }]}>
              Plans couldn't be loaded right now. Check your connection and try again.
            </Text>
            <TouchableOpacity activeOpacity={ActiveOpacity} onPress={retryLoadProducts} accessibilityRole="button" style={styles.retryBtn}>
              <Text style={[styles.restoreText, { color: colors.primary }]}>Try Again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
        )}
        <Text style={[type.caption, { marginTop: 24, textAlign: 'center', color: colors.textMuted }]}>
          Payment will be charged to your {Platform.OS === 'android' ? 'Google Play' : 'Apple ID'} account. Subscription automatically renews unless canceled at least 24 hours before the end of the current period.
        </Text>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20, marginTop: 12 }}>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => openLink('https://feelingmindful.com/apps/good-parts/privacy')}
            accessibilityRole="link"
            hitSlop={FOOTER_LINK_SLOP}
          >
            <Text style={[type.caption, { color: colors.textSecondary, textDecorationLine: 'underline' }]}>
              Privacy Policy
            </Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => openLink('https://feelingmindful.com/apps/good-parts/terms')}
            accessibilityRole="link"
            hitSlop={FOOTER_LINK_SLOP}
          >
            <Text style={[type.caption, { color: colors.textSecondary, textDecorationLine: 'underline' }]}>
              Terms of Use
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}
