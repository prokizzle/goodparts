import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { useTheme } from '../../src/theme/ThemeContext';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { Typography } from '../../src/design-tokens/typography';
import { signIn, type AuthProvider } from '../../src/services/accountAuth';

export default function SignInScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [pending, setPending] = useState<AuthProvider | null>(null);

  const handleSignIn = async (provider: AuthProvider) => {
    if (pending) return;
    setPending(provider);
    try {
      await signIn(provider);
      router.back();
    } finally {
      setPending(null);
    }
  };

  const busy = pending !== null;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.closeButton}
        >
          <GoodPartsIcon name="close" size={22} color={colors.textSecondary} />
        </Pressable>
      </View>

      <View style={styles.body}>
        <GoodPartsIcon name="sparkles" size={56} color={colors.primary} style={styles.glyph} />

        <Text style={[Typography.title, styles.title, { color: colors.textPrimary }]}>
          Create your account
        </Text>

        <Text style={[Typography.body, styles.subtitle, { color: colors.textSecondary }]}>
          Save your parts and sync across devices.
        </Text>

        <View style={styles.buttons}>
          <Pressable
            onPress={() => handleSignIn('apple')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Continue with Apple"
            style={({ pressed }) => [
              styles.pill,
              { backgroundColor: '#000000', opacity: busy && pending !== 'apple' ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            {pending === 'apple' ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={[Typography.body, styles.pillLabel, { color: colors.white }]}>
                 Continue with Apple
              </Text>
            )}
          </Pressable>

          <Pressable
            onPress={() => handleSignIn('google')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            style={({ pressed }) => [
              styles.pill,
              styles.pillBordered,
              {
                backgroundColor: colors.white,
                borderColor: colors.hairline,
                opacity: busy && pending !== 'google' ? 0.5 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {pending === 'google' ? (
              <ActivityIndicator color="#1a1a1a" />
            ) : (
              <Text style={[Typography.body, styles.pillLabel, { color: '#1a1a1a' }]}>
                Continue with Google
              </Text>
            )}
          </Pressable>
        </View>

        <Text style={[Typography.caption, styles.disclaimer, { color: colors.textMuted }]}>
          Demo sign-in — connects a placeholder account. Real Apple & Google sign-in is
          coming soon.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
  },
  closeButton: {
    width: 36,
    height: 36,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    paddingHorizontal: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  glyph: {
    marginBottom: 20,
  },
  title: {
    textAlign: 'center',
    marginBottom: 12,
  },
  subtitle: {
    textAlign: 'center',
    marginBottom: 36,
    maxWidth: 280,
  },
  buttons: {
    alignSelf: 'stretch',
    gap: 14,
  },
  pill: {
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  pillBordered: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillLabel: {
    fontWeight: '600',
  },
  disclaimer: {
    textAlign: 'center',
    marginTop: 28,
    maxWidth: 300,
  },
});
