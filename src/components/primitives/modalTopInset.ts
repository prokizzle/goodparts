import { Platform } from 'react-native';

/** How a React Native `<Modal>` is presented: its `presentationStyle`. */
export type ModalPresentation = 'pageSheet' | 'fullScreen';

/**
 * The top safe-area inset a modal's content needs, given the window's top inset (goodparts-acg).
 *
 * An iOS page sheet starts below the status bar, so it needs no window inset. Adding the inset
 * there left an empty band of about 59pt above each sheet's header on Dynamic Island phones.
 * A full-screen modal covers the status bar on both platforms. On Android, `pageSheet` is
 * ignored and the modal is full screen and edge to edge (GOO-493). Both of those need the
 * whole window inset. The bottom inset is not decided here: every presentation reaches the
 * home indicator.
 */
export function modalTopInset(windowTop: number, presentation: ModalPresentation, os: string = Platform.OS): number {
  return os === 'ios' && presentation === 'pageSheet' ? 0 : windowTop;
}
