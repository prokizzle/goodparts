# Settings screen — full functional wiring

**Date:** 2026-06-27
**Status:** Approved design
**Scope:** Make every row of `app/(tabs)/settings.tsx` functional. Today the screen is a static mockup — every row has a no-op `() => {}` handler and the profile card / counts / version are hardcoded.

## Decisions (resolved with user)

| Fork | Decision |
|---|---|
| Appearance | **Full dark mode now** — dark palette + theme context + migrate ~350 static token usages. Fold a text-size scale into the same context for the Display row. |
| Auth row | **Stubbed account auth**, default signed-out. Row label + action toggles "Sign in" ⇄ "Sign out". Real Google/Apple OAuth deferred. Stub operates on a *new* account-session concept, NOT the existing Firebase/Supabase anonymous session. |
| App lock | **Build it** — add `expo-local-authentication`, biometric gate + persisted toggle. Requires a dev-client rebuild. |
| Sync & backup | Keep the row; show real cloud-sync status (Supabase/Firebase) instead of hardcoded "iCloud". |
| All other rows | Keep and fully wire. |

## Existing capabilities (from codebase map)

- **Store** (`src/store/journalStore.ts`): `uid`, `entries[]`, `parts[]`, `mentions[]`, `subscriptionStatus`. Branches on `USE_SUPABASE`. No `signOut`, no `displayName`, counts not computed.
- **RevenueCat** (`src/revenuecat/provider.tsx`): `useRevenueCat()` → `customerInfo`, `isPro`, `restorePurchases`, `refreshCustomerInfo`, `offerings`, `activeProducts`. `ENTITLEMENT_ID = 'GoodParts Pro'`. `PaywallView` exists as reference.
- **Notifications** (`src/services/notifications.ts`): `setupNotifications`, `registerForPushNotifications`. No scheduling yet.
- **Routing**: expo-router. A `route?: Href` field existed on `SettingsRowConfig` (commit 7f7e21b) and was removed (af12d7c) — restore it.
- **Files/links**: `expo-file-system/legacy`, `expo-linking` installed. RN built-in `Share` available.
- **Installed deps**: expo-notifications, expo-file-system, expo-linking, react-native-purchases.
- **NOT installed**: `expo-local-authentication` (needed for App lock → new native dep + rebuild), datetimepicker (use custom picker), expo-sharing (use RN `Share`).

## New infrastructure

### 1. Theme system
- `src/design-tokens/colors.ts`: add `ColorsDark` palette beside `Colors` (light). Both exported.
- `src/theme/ThemeContext.tsx`: `ThemeProvider` + `useTheme()` → `{ scheme: 'light'|'dark'|'system', resolved: 'light'|'dark', colors, textScale, setScheme, setTextScale }`. `system` reads RN `useColorScheme()`. Persists via `appearancePreferences`.
- Migration: ~270 `Colors.x` + ~83 `Typography` usages move to consume `useTheme().colors`. Typography keeps font/size; color supplied at call site (existing `[Typography.body, { color }]` pattern). Staged via parallel workflow, typecheck-gated per screen.

### 2. Preferences services (`src/services/`, AsyncStorage-backed, 100% unit-tested)
- `appearancePreferences.ts` — theme scheme + textScale (S/M/L → 0.9 / 1.0 / 1.15). Key `goodparts:appearance`.
- `reminderPreferences.ts` — `{ enabled, hour, minute, weekdayBitmask }`. Key `goodparts:reminders`.
- `appLockPreferences.ts` — `{ enabled }`. Key `goodparts:applock`.
- `accountAuth.ts` — **stub**: `getAccount()`, `signIn(provider)`, `signOut()`, default signed-out, persisted. Key `goodparts:account`.

### 3. Store (`journalStore.ts`)
- Add `displayName: string | null` (extend `loadProfile`). Counts computed in-screen from array lengths. No erase action.

### 4. Routing
- Restore `route?: Href` on `SettingsRowConfig`.
- New `app/settings/` stack: `_layout.tsx`, `reminders.tsx`, `parts.tsx`, `theme.tsx`, `display.tsx`, `privacy.tsx`, `app-lock.tsx`, `export.tsx`, `sign-in.tsx`. Register `<Stack.Screen name="settings" />` in root layout.

## Per-row wiring

| Row | Behavior |
|---|---|
| Profile card | Dynamic initial, `N entries · M parts`, Plus/Pro badge from `useRevenueCat().isPro` + `subscriptionStatus`. |
| Reminders & rhythms | `→ settings/reminders`: enable toggle, custom time picker, weekday grid. Schedules via expo-notifications weekly triggers (one per weekday); restored on boot. |
| Parts management | `→ settings/parts`: list parts, rename / archive via store. |
| Theme | `→ settings/theme`: Light / Dark / System. |
| Display & typography | `→ settings/display`: text size S/M/L. |
| Privacy & data | `→ settings/privacy`: static info screen. |
| Sync & backup | Show real cloud-sync status (active backend), not "iCloud". |
| App lock | `→ settings/app-lock`: Face ID toggle. `AppLockGate` in root layout gates on foreground when enabled. |
| Export your data | `→ settings/export`: JSON of entries/parts/mentions/insights → FileSystem legacy → RN `Share`. |
| GoodParts Plus | Dynamic plan / renewal / Active badge; tap → paywall (if free) or `Purchases.showManageSubscriptions()` (if pro). New "Restore purchases" row. |
| Send feedback | `Linking.openURL('mailto:…')`. |
| Help & guides | `Linking.openURL('https://…')` or stub screen. |
| Sign in / Sign out | Stubbed `accountAuth`; label + action toggle; "Sign in" → `settings/sign-in` stub (Google/Apple buttons flip state). |
| Footer version | Read from expo `Constants` instead of hardcoded "2.0". |

## Delivery order
1. Theme infra + dark palette → migrate consumers (workflow) → typecheck green.
2. Preference services + tests.
3. Settings sub-screens + row wiring.
4. App lock dep + gate.
5. Subscription + export + reminders.

## Constraints / notes
- Coverage threshold: 100% on `.ts` source files (CI). New services need full unit tests; `.tsx` screens are exempt from the `.ts` threshold but still typecheck.
- Expo SDK 56: use `expo-file-system/legacy` for file writes; no datetimepicker dep.
- App lock needs `npx expo install expo-local-authentication` + `eas build --profile development` before it functions on device.
