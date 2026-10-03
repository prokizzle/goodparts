import type { AlertButton, AlertOptions } from 'react-native';

export const RENAME_FAILED = 'We couldn’t rename this part. Please try again.';
export const RENAME_CONFLICT = 'That name conflicts with another part. Please try a different one.';

/**
 * The dialog a rename suggestion raises when its name already belongs to another part: merge
 * this part into that one, or back out. Backing out reads "Cancel", not "Not now": it closes
 * the dialog and leaves the suggestion open, so it must not borrow the final-dismiss wording
 * (decision 024, GOO-941).
 */
export function renameCollisionAlert(args: {
  partName: string;
  suggestedName: string;
  onCancel: () => void;
  onMerge: () => void;
}): { title: string; message: string; buttons: AlertButton[]; options: AlertOptions } {
  return {
    title: 'Name already used',
    message: `Another part already uses “${args.suggestedName}”. Merge “${args.partName}” into it?`,
    buttons: [
      { text: 'Cancel', style: 'cancel', onPress: args.onCancel },
      { text: 'Merge', style: 'destructive', onPress: args.onMerge },
    ],
    options: { cancelable: true, onDismiss: args.onCancel },
  };
}
