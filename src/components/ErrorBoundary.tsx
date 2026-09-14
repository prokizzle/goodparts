import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { FontFamilies, type ThemedTypography } from '../design-tokens/typography';
import { HitTarget, Radius, Spacing } from '../design-tokens/spacing';
import { useTheme } from '../theme/ThemeContext';

interface Props {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    Sentry.captureException(error, {
      contexts: { react: { componentStack: info.componentStack } },
      mechanism: { handled: true, type: 'errorBoundary' } as any,
    });
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <ErrorFallback fallbackTitle={this.props.fallbackTitle} onReset={this.reset} />;
  }
}

function ErrorFallback({ fallbackTitle, onReset }: { fallbackTitle?: string; onReset: () => void }) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{fallbackTitle ?? 'Something snagged'}</Text>
      <Text style={styles.body}>This screen ran into an unexpected issue. Try again, and reach out if it keeps happening.</Text>
      <TouchableOpacity onPress={onReset} style={styles.button} activeOpacity={0.85} accessibilityRole="button">
        <Text style={styles.buttonText}>Try again</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors'], type: ThemedTypography) => StyleSheet.create({
  container: {
    flex: 1, padding: Spacing.xxl, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.background, gap: Spacing.md,
  },
  title: { ...type.title2, color: colors.textPrimary, textAlign: 'center' },
  body: { ...type.callout, color: colors.textSecondary, textAlign: 'center' },
  button: {
    marginTop: Spacing.sm, paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md,
    borderRadius: Radius.md, backgroundColor: colors.primary,
    minHeight: HitTarget, alignItems: 'center', justifyContent: 'center',
  },
  buttonText: { color: colors.textOnPrimary, fontFamily: FontFamilies.sansBold, fontWeight: '600', fontSize: 14.5 },
});
