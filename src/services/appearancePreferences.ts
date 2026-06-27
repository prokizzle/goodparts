import AsyncStorage from '@react-native-async-storage/async-storage';

const APPEARANCE_KEY = 'goodparts:appearance';

export type ThemeScheme = 'light' | 'dark' | 'system';
export type TextSize = 'small' | 'medium' | 'large';

export interface AppearancePrefs {
  scheme: ThemeScheme;
  textSize: TextSize;
}

// Multiplier applied to font sizes by the theme layer. 'medium' is 1.0 so the
// design tokens render at their authored size by default.
export const TEXT_SCALE: Record<TextSize, number> = {
  small: 0.9,
  medium: 1.0,
  large: 1.15,
};

export const DEFAULT_APPEARANCE: AppearancePrefs = { scheme: 'system', textSize: 'medium' };

const SCHEMES: readonly ThemeScheme[] = ['light', 'dark', 'system'];
const SIZES: readonly TextSize[] = ['small', 'medium', 'large'];

function isScheme(v: unknown): v is ThemeScheme {
  return typeof v === 'string' && (SCHEMES as readonly string[]).includes(v);
}

function isSize(v: unknown): v is TextSize {
  return typeof v === 'string' && (SIZES as readonly string[]).includes(v);
}

// Tolerant of empty storage, corrupt JSON, and partial/legacy objects — any
// unreadable field falls back to its default rather than throwing.
export async function getAppearance(): Promise<AppearancePrefs> {
  const raw = await AsyncStorage.getItem(APPEARANCE_KEY);
  if (!raw) return { ...DEFAULT_APPEARANCE };
  try {
    const parsed: unknown = JSON.parse(raw);
    const obj = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
    return {
      scheme: isScheme(obj.scheme) ? obj.scheme : DEFAULT_APPEARANCE.scheme,
      textSize: isSize(obj.textSize) ? obj.textSize : DEFAULT_APPEARANCE.textSize,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

async function writeAppearance(prefs: AppearancePrefs): Promise<void> {
  await AsyncStorage.setItem(APPEARANCE_KEY, JSON.stringify(prefs));
}

// Both setters do a read-modify-write on the same key. Serialize them through a
// single chain so a concurrent theme change and text-size change can't read the
// same base and clobber each other (lost update). The lock recovers after a
// failed op so one rejected write doesn't wedge later writes.
let writeLock: Promise<unknown> = Promise.resolve();
function serialize<T>(op: () => Promise<T>): Promise<T> {
  const result = writeLock.then(op);
  writeLock = result.catch(() => {});
  return result;
}

export function setThemeScheme(scheme: ThemeScheme): Promise<AppearancePrefs> {
  return serialize(async () => {
    const next: AppearancePrefs = { ...(await getAppearance()), scheme };
    await writeAppearance(next);
    return next;
  });
}

export function setTextSize(textSize: TextSize): Promise<AppearancePrefs> {
  return serialize(async () => {
    const next: AppearancePrefs = { ...(await getAppearance()), textSize };
    await writeAppearance(next);
    return next;
  });
}
