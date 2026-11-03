import { Stack } from 'expo-router';
import { useTheme } from '../src/theme/ThemeContext';
import {
  MoreWaysSheetContent,
  type MoreWaysSheetEntry,
} from '../src/components/journal/moreWays/MoreWaysSheet';
import { useSheetRouteHost } from '../src/components/sheets/useSheetRouteHost';

/** Home's "More ways to begin" sheet, as a native formSheet (goodparts-i4h; GOO-977). */
export default function MoreWaysSheetRoute() {
  const { colors } = useTheme();
  const { entry, close } = useSheetRouteHost<MoreWaysSheetEntry>('more-ways');
  return (
    <>
      <Stack.Screen options={{ contentStyle: { backgroundColor: colors.surfaceOverlay } }} />
      {entry ? (
        <MoreWaysSheetContent
          entries={entry.entries}
          headingRef={entry.headingRef}
          onChoose={(choice) => close(() => entry.onChoose(choice))}
          onClose={() => close(entry.onDismiss)}
        />
      ) : null}
    </>
  );
}
