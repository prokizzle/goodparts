import { Alert } from 'react-native';
import type { UndoableMerge } from '../../supabase/journal';

export interface MergeUndoDeps {
  getUndoableMerge: (primaryId: string) => Promise<UndoableMerge | null>;
  undoMerge: (mergeId: string) => Promise<void>;
}

/** After a successful merge, offer a one-tap Undo (GOO-312). Looks up the undoable
 *  merge for the surviving part and, if there is one, shows an alert whose Undo
 *  action reverses it. Best-effort: if the lookup fails or there's nothing to undo,
 *  it no-ops silently — the merge itself already succeeded, undo is a bonus. Resolves whether
 *  the alert showed: it says "Parts merged", so callers skip their own announcement (GOO-941). */
export async function offerMergeUndo(primaryId: string, deps: MergeUndoDeps): Promise<boolean> {
  let undoable: UndoableMerge | null;
  try {
    undoable = await deps.getUndoableMerge(primaryId);
  } catch {
    return false;
  }
  if (!undoable) return false;
  const { mergeId, secondaryName } = undoable;
  const message = secondaryName
    ? `Merged “${secondaryName}” in. You can undo this.`
    : 'Parts merged. You can undo this.';
  Alert.alert('Parts merged', message, [
    { text: 'Keep', style: 'cancel' },
    {
      text: 'Undo',
      onPress: () => {
        void deps.undoMerge(mergeId).catch(() =>
          Alert.alert('Could not undo', 'Something went wrong undoing the merge. Please try again.'),
        );
      },
    },
  ]);
  return true;
}
