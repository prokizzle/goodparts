import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRevenueCat } from '../revenuecat/provider';
import { ENTITLEMENT_ID } from '../revenuecat/config';
import { isPurchaseUserCancelled } from '../revenuecat/errors';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';
import { PRO_FEATURES } from './paywallCopy';
import { PaywallFeatureRow } from './paywall/PaywallFeatureRow';
import { PaywallCTAButton } from './paywall/PaywallCTAButton';
import { styles } from './PaywallView.styles';

interface PaywallViewProps { onDismiss: () => void }

export function PaywallView({ onDismiss }: PaywallViewProps) {
  const { offerings, purchasePackage, purchaseProduct, activeProducts, restorePurchases, isReady } = useRevenueCat();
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
        <TouchableOpacity onPress={onDismiss} style={styles.closeBtn}>
          <Text style={styles.closeIcon}>✕</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <TouchableOpacity onPress={handleRestore} style={styles.restoreBtn}>
          <Text style={styles.restoreText}>Restore</Text>
        </TouchableOpacity>
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        <Text style={Typography.display}>GoodParts<Text style={{ color: Colors.accent }}> Pro</Text></Text>
        <Text style={[Typography.subheadline, { marginTop: 8, color: 'rgba(30,30,30,0.6)', fontStyle: 'normal' }]}>
          Unlimited journaling, advanced insights, priority support
        </Text>
        <View style={styles.featureList}>
          {PRO_FEATURES.map((f) => <PaywallFeatureRow key={f} label={f} />)}
        </View>
        {!isReady ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={Colors.primary} />
        ) : products.length > 0 ? (
          <View style={styles.productList}>
            {products.map((pkg: any) => (
              <PaywallCTAButton key={pkg.identifier} identifier={pkg.identifier} packageType={pkg.packageType} priceString={pkg.product.priceString} purchasing={purchasing} onPress={() => handlePurchase(pkg)} />
            ))}
          </View>
        ) : activeProducts && activeProducts.length > 0 ? (
          <View style={styles.productList}>
            {activeProducts.map((p: any) => (
              <PaywallCTAButton key={p.identifier} identifier={p.identifier} priceString={p.priceString} purchasing={purchasing} onPress={() => handlePurchase(p)} />
            ))}
          </View>
        ) : (
          <Text style={[Typography.caption, { marginTop: 40, textAlign: 'center' }]}>Loading products...</Text>
        )}
        <Text style={[Typography.caption, { marginTop: 24, textAlign: 'center', color: 'rgba(30,30,30,0.35)' }]}>
          Payment will be charged to your Apple ID account. Subscription automatically renews unless canceled at least 24 hours before the end of the current period.
        </Text>
      </ScrollView>
    </View>
  );
}
