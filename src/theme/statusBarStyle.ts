import type { StatusBarStyle } from 'expo-status-bar';

/**
 * Status-bar icon tint for a resolved scheme — the inverse of the background.
 *
 * Under SDK 57's mandatory edge-to-edge the Android status bar is transparent over the
 * app, and without an explicit `<StatusBar>` its icon tint follows the system uiMode, not
 * the in-app theme: dark in-app on a light system meant dark icons on `#1a1e18`
 * (GOO-487). Pure so the mapping is pinned by a test; `ThemedStatusBar` renders it.
 */
export function statusBarStyleFor(resolved: 'light' | 'dark'): StatusBarStyle {
  return resolved === 'dark' ? 'light' : 'dark';
}
