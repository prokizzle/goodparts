import { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSecurityNotice } from '../../hooks/useSecurityNotice';
import { useRecording } from '../recording/RecordingProvider';
import { SecurityNoticeBanner } from './SecurityNoticeBanner';
import { WindowInsetsContext } from './ModalSafeArea';

/**
 * Puts the in-app security notice (GOO-913) above every screen, in the layout flow rather than
 * over it: the banner takes the safe-area top and the screens below read a top inset of 0, so
 * nothing is covered and every back button and the recording stop control stay reachable.
 *
 * A React Native `<Modal>` is a window of its own, above the banner, so it needs the real top
 * inset back: wrap its content in ModalSafeArea, which reads the WindowInsetsContext set here.
 *
 * The tree is the same with and without a notice, so the stack below is never remounted when
 * the banner appears or goes; only the banner and the inset value change.
 */
export function SecurityNoticeFrame({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { handoffBlocked } = useRecording();
  const { notice, ack, acknowledge } = useSecurityNotice();
  const childInsets = useMemo(() => (notice ? { ...insets, top: 0 } : insets), [insets, notice]);

  return (
    <WindowInsetsContext.Provider value={insets}>
      <View style={styles.fill}>
        {notice ? (
          <SecurityNoticeBanner
            notice={notice}
            ack={ack}
            onAcknowledge={acknowledge}
            topInset={insets.top}
            quiet={handoffBlocked}
          />
        ) : null}
        <View style={styles.fill}>
          <SafeAreaInsetsContext.Provider value={childInsets}>{children}</SafeAreaInsetsContext.Provider>
        </View>
      </View>
    </WindowInsetsContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
