import { StatusBar } from 'expo-status-bar';
import { useTheme } from './ThemeContext';
import { statusBarStyleFor } from './statusBarStyle';

/**
 * Keeps the status-bar icon tint on the resolved in-app scheme rather than the system's.
 * Rendered once, inside ThemeProvider, from the root layout (GOO-487).
 */
export function ThemedStatusBar() {
  const { resolved } = useTheme();
  return <StatusBar style={statusBarStyleFor(resolved)} />;
}
