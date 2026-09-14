import { Alert } from 'react-native';

export interface ConfirmDestructiveOptions {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  cancelLabel?: string;
}

/** One confirmation shape for irreversible actions: a cancel-styled Cancel
 *  (iOS bolds it and Android back dismisses) and a destructive-styled confirm
 *  that is the only path to `onConfirm`. */
export function confirmDestructive({
  title,
  message,
  confirmLabel,
  onConfirm,
  cancelLabel = 'Cancel',
}: ConfirmDestructiveOptions): void {
  Alert.alert(
    title,
    message,
    [
      { text: cancelLabel, style: 'cancel' },
      { text: confirmLabel, style: 'destructive', onPress: onConfirm },
    ],
    { cancelable: true },
  );
}
