import { useRef } from 'react';
import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { confirmDestructive } from '../primitives';
import { LETTER_COPY } from './letterCopy';

/**
 * Leaving a letter with typed words not yet saved asks first (GOO-787), however the user leaves:
 * the on-screen Back, which this returns, or iOS swipe-back and Android's back button, which remove
 * the screen without it. While `unsaved` is true the screen refuses removal and asks the same
 * question; Leave lets that removal through. Once the user has said Leave, whichever way they left
 * is not asked about again.
 */
export function useLetterLeaveGuard(unsaved: boolean, onLeave: () => void): () => void {
  const navigation = useNavigation();
  const confirmed = useRef(false);

  const confirmLeave = (proceed: () => void) =>
    confirmDestructive({
      title: LETTER_COPY.leaveTitle,
      message: LETTER_COPY.leaveMessage,
      confirmLabel: LETTER_COPY.leaveConfirm,
      cancelLabel: LETTER_COPY.leaveCancel,
      onConfirm: () => {
        confirmed.current = true;
        proceed();
      },
    });

  usePreventRemove(unsaved, ({ data }) => {
    if (confirmed.current) navigation.dispatch(data.action);
    else confirmLeave(() => navigation.dispatch(data.action));
  });

  return () => (unsaved ? confirmLeave(onLeave) : onLeave());
}
