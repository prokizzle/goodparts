import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';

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
    return (
      <View style={styles.container}>
        <Text style={styles.title}>{this.props.fallbackTitle ?? 'Something snagged'}</Text>
        <Text style={styles.body}>This screen ran into an unexpected issue. Try again, and reach out if it keeps happening.</Text>
        <TouchableOpacity onPress={this.reset} style={styles.button} activeOpacity={0.85}>
          <Text style={styles.buttonText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.background, gap: 12,
  },
  title: { fontFamily: Typography.title2.fontFamily, fontSize: 22, color: Colors.textPrimary, textAlign: 'center' },
  body: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  button: {
    marginTop: 8, paddingHorizontal: 20, paddingVertical: 12,
    borderRadius: 12, backgroundColor: Colors.primary,
  },
  buttonText: { color: Colors.textOnPrimary, fontWeight: '600', fontSize: 14.5 },
});
