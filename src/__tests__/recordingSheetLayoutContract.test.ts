import { readFileSync } from 'fs';
import { join } from 'path';

it('bounds the prompt scroller below the pinned recording controls', () => {
  const source = readFileSync(join(__dirname, '../components/recording/RecordingSheet.tsx'), 'utf8');
  // BottomSheetView injects absolute positioning without a bottom constraint,
  // so flex on its children cannot bound long prompt content to the sheet.
  expect(source).not.toContain('BottomSheetView');
  expect(source).toContain('<View style={styles.content}>');
  expect(source).toMatch(/content:\s*\{\s*flex: 1/);
  expect(source).toMatch(/expanded:\s*\{\s*flex: 1/);
  expect(source).toContain("accessibilityLabel={opening ? 'Cancel recording' : 'Stop recording'}");
  expect(source.indexOf("accessibilityLabel={opening ? 'Cancel recording' : 'Stop recording'}")).toBeLessThan(
    source.indexOf('<BottomSheetScrollView'),
  );
});
