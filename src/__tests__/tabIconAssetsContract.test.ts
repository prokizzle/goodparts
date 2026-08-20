// Contract guard for the generated Android tab-bar drawables (GOO-502) — read
// off disk because Metro bundles the on-disk XML and the Compose Icon renders
// it. The shapes come from scripts/generate-tab-icons.py, which extracts the
// SAME Ionicons glyphs GoodPartsIcon renders — one icon language. Regenerate
// (not hand-edit) after an @expo/vector-icons upgrade.
import { readFileSync } from 'fs';
import { join } from 'path';
import { TAB_ROUTE_NAMES } from '../components/navigation/tabConfig';

describe('tab icon drawables (GOO-502)', () => {
  it.each([...TAB_ROUTE_NAMES])('%s.xml is a tinted single-path VectorDrawable', (route) => {
    const xml = readFileSync(join(__dirname, `../../assets/tab-icons/${route}.xml`), 'utf8');
    // Well-formed enough for AAPT: vector root, android namespace, one path
    // with non-trivial data, and a solid fill the Compose tint can replace.
    expect(xml).toContain('<vector xmlns:android=');
    expect(xml).toContain('android:viewportWidth=');
    expect(xml).toContain('android:fillColor="#FF000000"');
    const pathData = xml.match(/android:pathData="([^"]+)"/)?.[1] ?? '';
    expect(pathData.length).toBeGreaterThan(100);
    // Generated from the font outline: starts with an absolute moveto and
    // never carries scientific notation, which VectorDrawable rejects.
    expect(pathData.startsWith('M')).toBe(true);
    expect(pathData).not.toMatch(/e[-+]?\d/i);
  });
});
