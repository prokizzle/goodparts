import { createContext, useContext, type ReactNode } from 'react';
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

/**
 * The window's real safe-area insets, set by SecurityNoticeFrame while it hands the screens below
 * its banner a top inset of 0. Null outside the frame.
 */
export const WindowInsetsContext = createContext<EdgeInsets | null>(null);

/**
 * Wrap the content of every React Native `<Modal>` mounted under SecurityNoticeFrame.
 *
 * React context reaches into a Modal's portal, but a Modal is its own full-screen window, above
 * the banner: on Android a pageSheet is full screen and edge to edge. Without this, a Modal shown
 * while a security notice is up reads the frame's top of 0 and puts its header under the status
 * bar (the GOO-493 regression). This gives it the window's real insets back; outside the frame it
 * changes nothing.
 */
export function ModalSafeArea({ children }: { children: ReactNode }) {
  const windowInsets = useContext(WindowInsetsContext);
  if (!windowInsets) return <>{children}</>;
  return <SafeAreaInsetsContext.Provider value={windowInsets}>{children}</SafeAreaInsetsContext.Provider>;
}

/**
 * The window's real insets, for a screen that lays out a `<Modal>` it renders itself (the Modal's
 * content reads the screen's own values). Outside the frame, the ordinary safe-area insets.
 */
export function useWindowInsets(): EdgeInsets {
  const safeArea = useSafeAreaInsets();
  return useContext(WindowInsetsContext) ?? safeArea;
}
