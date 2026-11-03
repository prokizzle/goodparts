import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { Colors, ColorsDark, makeRoles, type ThemeColors, type ThemedRoles } from '../design-tokens/colors';
import { makeTypography, type ThemedTypography } from '../design-tokens/typography';
import { applyAppearanceOverride } from './appearanceOverride';
import {
  getAppearance,
  setThemeScheme as persistScheme,
  setTextSize as persistTextSize,
  DEFAULT_APPEARANCE,
  TEXT_SCALE,
  type ThemeScheme,
  type TextSize,
} from '../services/appearancePreferences';

export interface ThemeContextValue {
  scheme: ThemeScheme; // user's choice: light | dark | system
  resolved: 'light' | 'dark'; // what 'system' actually resolves to right now
  colors: ThemeColors;
  roles: ThemedRoles; // GOO-437: role label+color resolved against `colors`, not frozen to light
  type: ThemedTypography; // theme + text-scale aware Typography variants
  textSize: TextSize;
  textScale: number;
  ready: boolean; // false until persisted prefs have loaded
  setScheme: (scheme: ThemeScheme) => void;
  setTextSize: (size: TextSize) => void;
}

function resolveScheme(scheme: ThemeScheme, system: string | null | undefined): 'light' | 'dark' {
  if (scheme === 'system') return system === 'dark' ? 'dark' : 'light';
  return scheme;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [scheme, setSchemeState] = useState<ThemeScheme>(DEFAULT_APPEARANCE.scheme);
  const [textSize, setTextSizeState] = useState<TextSize>(DEFAULT_APPEARANCE.textSize);
  const [ready, setReady] = useState(false);
  // Set once the user changes a preference, so the async hydration below can't
  // revert a fast startup change back to the persisted value. Tracked per field
  // so changing the scheme early doesn't also block hydrating the text size.
  const schemeDirtyRef = useRef(false);
  const sizeDirtyRef = useRef(false);

  useEffect(() => {
    let active = true;
    getAppearance()
      .then((prefs) => {
        if (!active) return;
        if (!schemeDirtyRef.current) {
          applyAppearanceOverride(prefs.scheme);
          setSchemeState(prefs.scheme);
        }
        if (!sizeDirtyRef.current) setTextSizeState(prefs.textSize);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const setScheme = useCallback((next: ThemeScheme) => {
    schemeDirtyRef.current = true;
    applyAppearanceOverride(next);
    setSchemeState(next); // optimistic — UI reflects the choice immediately
    persistScheme(next).catch(() => {});
  }, []);

  const setTextSize = useCallback((next: TextSize) => {
    sizeDirtyRef.current = true;
    setTextSizeState(next);
    persistTextSize(next).catch(() => {});
  }, []);

  // Keep the native root view background in sync with the theme so overscroll
  // and screen transitions don't flash the wrong color (white in dark mode).
  // System UI (alerts, sheets, the keyboard) follows through applyAppearanceOverride, called
  // where the scheme is set rather than here (goodparts-3vp): run in this effect, after the
  // render, a switch back to System would leave useColorScheme() reading the forced value until
  // the next native appearance event.
  useEffect(() => {
    const resolved = resolveScheme(scheme, system);
    const palette = resolved === 'dark' ? ColorsDark : Colors;
    SystemUI.setBackgroundColorAsync(palette.background).catch(() => {});
  }, [scheme, system]);

  const resolved = resolveScheme(scheme, system);
  const colors = resolved === 'dark' ? ColorsDark : Colors;
  const textScale = TEXT_SCALE[textSize];

  // Memoized beside colors so every consumer of `type` shares one variant set
  // per (palette, text scale) pair instead of rebuilding it on each render.
  const type = useMemo(() => makeTypography(colors, textScale), [colors, textScale]);
  const roles = useMemo(() => makeRoles(colors), [colors]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      scheme,
      resolved,
      colors,
      roles,
      type,
      textSize,
      textScale,
      ready,
      setScheme,
      setTextSize,
    }),
    [scheme, resolved, colors, roles, type, textSize, textScale, ready, setScheme, setTextSize],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

// Falls back to the light palette when used outside a provider so that isolated
// component tests and any pre-migration render path stay safe.
const fallbackType = makeTypography(Colors);
const fallbackRoles = makeRoles(Colors);

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx) return ctx;
  return {
    scheme: 'light',
    resolved: 'light',
    colors: Colors,
    roles: fallbackRoles,
    type: fallbackType,
    textSize: 'medium',
    textScale: 1,
    ready: true,
    setScheme: () => {},
    setTextSize: () => {},
  };
}
