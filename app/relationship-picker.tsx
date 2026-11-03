import { Stack } from 'expo-router';
import { useTheme } from '../src/theme/ThemeContext';
import {
  RelationshipPickerContent,
  type RelationshipPickerEntry,
} from '../src/components/mention/RelationshipPicker';
import { useSheetRouteHost } from '../src/components/sheets/useSheetRouteHost';

/** Mention detail's relationship picker, as a native formSheet (goodparts-i4h; GOO-457). */
export default function RelationshipPickerRoute() {
  const { colors } = useTheme();
  const { entry, close } = useSheetRouteHost<RelationshipPickerEntry>('relationship-picker');
  return (
    <>
      <Stack.Screen options={{ contentStyle: { backgroundColor: colors.surfaceOverlay } }} />
      {entry ? (
        <RelationshipPickerContent
          personName={entry.personName}
          current={entry.current}
          blocked={entry.blocked}
          notice={entry.notice}
          onSelect={(value) => close(() => entry.onSelect(value))}
          onClose={() => close(entry.onDismiss)}
        />
      ) : null}
    </>
  );
}
