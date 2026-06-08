import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRevenueCat } from '../revenuecat/provider';
import { ENTITLEMENT_ID } from '../revenuecat/config';
import { isPurchaseUserCancelled } from '../revenuecat/errors';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';

interface PaywallViewProps { onDismiss: () => void }

export function PaywallView({ onDismiss }: PaywallViewProps) {
  const { offerings, purchasePackage, purchaseProduct, activeProducts, restorePurchases, isReady } = useRevenueCat();
  const [purchasing, setPurchasing] = useState(false);
  const insets = useSafeAreaInsets();
  const products = offerings || [];

  const handlePurchase = async (item: any) => {
    setPurchasing(true);
    try {
      if (item.packageType) {
        await purchasePackage(item);
      } else {
        await purchaseProduct(item);
      }
      onDismiss();
    } catch (e: any) {
      if (!isPurchaseUserCancelled(e)) {
        const message = 'Purchase could not be completed. Please try again.';
        Alert.alert('Purchase failed', message);
      }
    } finally { setPurchasing(false); }
  };

  const handleRestore = async () => {
    try {
      const info = await restorePurchases();
      if (info.entitlements.active[ENTITLEMENT_ID]) onDismiss();
      else Alert.alert('No purchases found', 'No active subscription was found to restore.');
    } catch {
      const message = 'Restore could not be completed. Please try again.';
      Alert.alert('Restore failed', message);
    }
  };

  return (
    <View style={styles.root}>
      <View style={{ height: insets.top }} />
      <View style={styles.header}>
        <TouchableOpacity onPress={onDismiss} style={styles.closeBtn}><Text style={styles.closeIcon}>✕</Text></TouchableOpacity>
        <View style={{ flex: 1 }} />
        <TouchableOpacity onPress={handleRestore} style={styles.restoreBtn}><Text style={styles.restoreText}>Restore</Text></TouchableOpacity>
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        <Text style={Typography.display}>GoodParts<Text style={{ color: Colors.accent }}> Pro</Text></Text>
        <Text style={[Typography.subheadline, { marginTop: 8, color: 'rgba(30,30,30,0.6)', fontStyle: 'normal' }]}>Unlimited journaling, advanced insights, priority support</Text>
        <View style={styles.featureList}>
          {['Unlimited voice entries', 'Advanced IFS analysis', 'Priority support', 'Full parts map', 'Historical insights'].map((f, i) => (
            <View key={i} style={styles.featureRow}><Text style={styles.featureIcon}>●</Text><Text style={[Typography.body, { color: '#1A1A1A' }]}>{f}</Text></View>
          ))}
        </View>
        {!isReady ? <ActivityIndicator style={{ marginTop: 40 }} color={Colors.primary} /> :
         products.length > 0 ? (
          <View style={styles.productList}>{products.map(pkg => (
            <TouchableOpacity key={pkg.identifier} style={styles.productCard} onPress={() => handlePurchase(pkg)} disabled={purchasing} activeOpacity={0.7}>
              <View style={styles.productLeft}><Text style={styles.productTitle}>{pkg.packageType === 'LIFETIME' ? 'Lifetime' : pkg.packageType === 'ANNUAL' ? 'Annual' : 'Monthly'}</Text><Text style={styles.productPrice}>{pkg.product.priceString}</Text></View>
              <View style={[styles.productBtn, { backgroundColor: Colors.primary }]}><Text style={styles.productBtnText}>{purchasing ? '...' : 'Buy'}</Text></View>
            </TouchableOpacity>
          ))}</View>
        ) : activeProducts && activeProducts.length > 0 ? (
          <View style={styles.productList}>{activeProducts.map((p: any) => (
            <TouchableOpacity key={p.identifier} style={styles.productCard} onPress={() => handlePurchase(p)} disabled={purchasing} activeOpacity={0.7}>
              <View style={styles.productLeft}><Text style={styles.productTitle}>{p.identifier.includes('lifetime') ? 'Lifetime' : p.identifier.includes('annual') ? 'Annual' : 'Monthly'}</Text><Text style={styles.productPrice}>{p.priceString}</Text></View>
              <View style={[styles.productBtn, { backgroundColor: Colors.primary }]}><Text style={styles.productBtnText}>{purchasing ? '...' : 'Buy'}</Text></View>
            </TouchableOpacity>
          ))}</View>
        ) : <Text style={[Typography.caption, { marginTop: 40, textAlign: 'center' }]}>Loading products...</Text>}
        <Text style={[Typography.caption, { marginTop: 24, textAlign: 'center', color: 'rgba(30,30,30,0.35)' }]}>Payment will be charged to your Apple ID account. Subscription automatically renews unless canceled at least 24 hours before the end of the current period.</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 12 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(30,30,30,0.05)', alignItems: 'center', justifyContent: 'center' },
  closeIcon: { fontSize: 16, color: 'rgba(30,30,30,0.6)' },
  restoreBtn: { paddingHorizontal: 12, paddingVertical: 6 },
  restoreText: { ...Typography.captionBold, color: Colors.primary },
  body: { flex: 1 },
  bodyContent: { padding: 24, paddingBottom: 60 },
  featureList: { marginTop: 32, gap: 12 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureIcon: { fontSize: 14, color: Colors.primary, fontFamily: Typography.title2.fontFamily, width: 20, textAlign: 'center' },
  productList: { marginTop: 32, gap: 10 },
  productCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surfaceCard, borderRadius: 14, padding: 16, borderWidth: 0.5, borderColor: Colors.hairline, gap: 12 },
  productLeft: { flex: 1 },
  productTitle: { ...Typography.headline, color: '#1A1A1A' },
  productPrice: { ...Typography.body, color: 'rgba(30,30,30,0.6)', marginTop: 2 },
  productBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999 },
  productBtnText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, fontWeight: '700', color: Colors.white },
});
