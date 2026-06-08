# EAS Build Default Icon Fallback in Expo SDK 56 Monorepos

## Executive Summary

- **Monorepo Path Resolution Mismatch**: EAS resolves the `icon` path in app.json relative to the directory containing `eas.json`, not relative to the app subdirectory. A path like `./assets/icon.png` resolves from the workspace root and silently fails if the file is not found there, causing EAS to fall back to the default Expo icon. -> Set `projectRoot` in eas.json to point to the app directory (e.g., `"projectRoot": "apps/goodparts-mobile"`) so that icon paths resolve correctly, or use a path relative to the workspace root (e.g., `"./apps/goodparts-mobile/assets/icon.png"`).
- **EAS Build Cache Retention**: EAS caches native project artifacts between builds; if a prior build used the default icon, the cached ios/ directory retains the old AppIcon.appiconset even after app.json is corrected. -> Always run `eas build --clear-cache --platform ios` after changing icon configuration to force a full native project regeneration.
- **TestFlight CDN Icon Caching**: Apple's TestFlight distribution CDN caches app icons and may serve a stale default icon for up to 24 hours even after a corrected build reaches TestFlight. -> Delete the TestFlight build from the device, reinstall, and wait up to 24 hours for the CDN cache to purge before concluding the icon is still broken.
- **Silent Fallback on Missing File**: When the resolved icon path does not point to a valid file at prebuild time, Expo does not raise a build error; it silently substitutes the default icon into `Images.xcassets/AppIcon.appiconset`. -> Run `npx expo prebuild --clean` locally and inspect `ios/<PROJECT>/Images.xcassets/AppIcon.appiconset/` to confirm your custom icon is present before triggering a remote EAS build.
- **app.config.js/ts Precedence Over app.json**: If the project uses a dynamic `app.config.js` or `app.config.ts`, the values it exports take precedence over static `app.json`. An icon path defined only in `app.json` but missing from the dynamic config will be dropped. -> Verify the resolved config with `npx expo config --type public` and confirm the `icon` field appears with the correct path.
- **Config Plugin Interference**: `expo-splash-screen` has a built-in config plugin that modifies native asset catalogs during prebuild. If misconfigured, it can overwrite or conflict with the icon assets that prebuild generated. -> Review all plugins in the `plugins` array of your app config; check their execution order and ensure splash-screen configuration does not reference or replace the AppIcon asset catalog.
- **Relative Path Traversal with `../`**: A historical issue in expo-updates (GitHub issue #8423) showed that asset paths containing `../` are not properly handled by the native asset resolver, causing assets to be silently dropped. -> Avoid `../` in icon paths; keep assets within the app directory tree and reference them with `./` or absolute project-relative paths.

---

## How Expo Resolves the Icon Path During EAS Build

The `icon` field in the Expo app config specifies a local file path to the app's icon image. The documentation states: "Add the icon in app config. Open the app config and add the local path as the value of icon property to point it to your new app icon" ([1]). The path is **relative to the project root** - which is the directory where the Expo app config (app.json or app.config.js) is located, or more precisely, where the Expo CLI resolves the project root to be.

During an EAS Build, the critical question is: **what directory does EAS treat as the project root?** The answer depends on the `projectRoot` setting in `eas.json`. According to the EAS documentation, when `projectRoot` is explicitly defined, it overrides the default behavior where EAS assumes the project root is the directory containing `eas.json` ([20]). In a monorepo where `eas.json` sits at the workspace root (e.g., `/monorepo/eas.json`) while the app lives in a subdirectory (e.g., `/monorepo/apps/goodparts-mobile/`), the default behavior resolves `./assets/icon.png` as `/monorepo/assets/icon.png` rather than `/monorepo/apps/goodparts-mobile/assets/icon.png`.

This is the single most common cause of the default icon appearing on TestFlight: the icon file exists at the app-level path but EAS is looking at the wrong directory. The failure is silent - no build error is raised, and EAS simply substitutes the default Expo icon into the generated `Images.xcassets/AppIcon.appiconset`.

**Diagnostic step**: Run `npx expo config --type public` from the directory where EAS runs. Inspect the `icon` field in the output. Then verify the file exists at the resolved path. If the path is wrong, the icon will not be found.

---

## Monorepo Path Resolution: The Primary Suspect

For a monorepo project like `goodparts-mobile`, the relationship between `eas.json` location, `projectRoot`, and icon path resolution is the most likely root cause. The Expo monorepo documentation explicitly states that you must "Run all EAS CLI commands from the root of the app directory" and that "each app directory should have its own copy of eas.json" (Set up EAS Build with a monorepo - Expo Documentation). However, many monorepo setups place a single `eas.json` at the workspace root and use `projectRoot` to point to the app.

| Configuration | Where eas.json lives | projectRoot value | Icon path resolution base | Risk |
|---|---|---|---|---|
| Standard single app | App root | Not set | App root (same as eas.json) | None - paths resolve correctly |
| Monorepo, eas.json at app level | `apps/goodparts-mobile/eas.json` | Not set | `apps/goodparts-mobile/` | Low - paths resolve from app dir |
| Monorepo, eas.json at workspace root | `/eas.json` | `"apps/goodparts-mobile"` | `apps/goodparts-mobile/` | Medium - correct if projectRoot is set |
| Monorepo, eas.json at workspace root | `/eas.json` | Not set or wrong | Workspace root `/` | **High** - `./assets/icon.png` resolves to `/assets/icon.png` |

The last row is the most dangerous pattern and the most likely cause of the issue described. Without `projectRoot` set, EAS resolves the icon path from the workspace root, finds no file there, and silently falls back to the default icon.

**Fix**: Add `"projectRoot": "apps/goodparts-mobile"` (or the appropriate relative path from the workspace root to the app directory) to the relevant build profile in `eas.json`. This tells EAS to resolve all app config paths - including the icon - relative to the app directory.

---

## EAS Build Caching and Native Artifact Retention

Even after fixing the path resolution, a cached EAS build can retain the old default icon. The EAS build server caches the generated native project (`ios/` and `android/` directories) between builds to speed up subsequent runs. If a previous build generated the native project with the default icon, a subsequent build without cache clearing will reuse that native project, including the stale `AppIcon.appiconset`.

The Stack Overflow discussion on this topic identifies this as a primary cause: "without using the `--clear-cache` flag on subsequent builds, the old icons will be reused even if the app.json configuration has been updated" ([5]).

**Fix**: After any icon configuration change, build with `eas build --clear-cache --platform ios`. This forces EAS to regenerate the entire native project from scratch, ensuring the custom icon is compiled into the bundle.

---

## TestFlight CDN Caching: A Secondary Obstacle

After a successful EAS build with the correct icon, the icon may still appear as the default Expo icon in TestFlight. This is because Apple's TestFlight CDN caches app icons for distribution. The Reddit discussion on this exact issue confirms: "Apple's TestFlight CDN caches the app icon; users are advised to delete the TestFlight build from their device, reinstall, and wait up to 24 hours for the cached default icon to be purged from the distribution pipeline" ([14]).

This means that even after fixing the underlying configuration issue, developers may falsely conclude the fix did not work because TestFlight is still serving the cached default icon.

**Diagnostic step**: Before assuming the fix failed, check the build artifacts directly. Download the build from EAS, extract the IPA, and inspect `AppStoreInfo.plist` and `Assets.xcassets/AppIcon.appiconset/` for the custom icon. If the custom icon is present in the IPA but TestFlight shows the default, the issue is Apple's cache, not the build.

---

## Config Plugin Interference During Prebuild

Expo's Continuous Native Generation (CNG) workflow generates the native iOS and Android projects from the app config during `expo prebuild`. This is when the icon is written into `Images.xcassets/AppIcon.appiconset`. Config plugins execute during this same prebuild phase and can modify the native project in arbitrary ways.

The `expo-splash-screen` package includes a built-in config plugin that "lets you configure properties such as the splash icon and background color" ([8]). The Expo documentation warns: "Do not use" the legacy manual configuration approach alongside the config plugin. If a config plugin modifies the `Images.xcassets` catalog after the icon has been written, or if it references the same icon file with a different resolved path, it could overwrite or corrupt the AppIcon entries.

In SDK 56, config plugins are even more powerful: "Config plugins are now loaded with the same module loader that configs themselves use... reference local .ts files in your plugins list, or write config plugins with .mjs or .cjs extensions" ([27]). This flexibility means custom plugins could also inadvertently interfere with icon generation.

**Diagnostic step**: Run `npx expo prebuild --clean` locally and inspect the `ios/` directory. Check `ios/goodpartsmobile/Images.xcassets/AppIcon.appiconset/Contents.json` to verify the custom icon entries are present and the file references point to actual PNG files. If the AppIcon entries are missing or reference nonexistent files, a config plugin may be interfering.

---

## app.config.js/ts Precedence Over Static app.json

If the project uses a dynamic `app.config.js` or `app.config.ts` file alongside `app.json`, the dynamic config takes precedence. The app config documentation confirms that values exported from the dynamic config override the static `app.json` fields ([2]). If the `icon` field is defined in `app.json` but the dynamic config does not include it (or explicitly sets it to a different value), the `app.json` icon setting is effectively ignored.

This is particularly common in monorepos where `app.config.js` reads environment variables or shared configuration, and the `icon` field gets dropped during the dynamic resolution.

**Diagnostic step**: Run `npx expo config --type public` and examine the resolved `icon` field. If it is missing or points to the wrong path, the dynamic config is overriding it. Explicitly set the `icon` field in the dynamic config's return value.

---

## Relative Path Traversal (`../`) Issues

A historical issue in expo-updates demonstrated that asset paths containing `../` (parent directory references) are not properly handled by the native asset resolver, causing assets to be silently dropped from the bundle ([10]). While this issue was filed against expo-updates specifically, the underlying pattern affects any asset path resolution during the native build phase.

In a monorepo, the temptation to place shared assets in a parent directory (e.g., `../../shared/assets/icon.png`) can trigger this exact failure mode. The build succeeds but the icon asset is not embedded in the native project.

**Fix**: Keep icon assets within the app directory tree and reference them with `./` prefixed paths. Avoid any path that traverses upward with `../`.

---

## Prebuild and CNG Icon Generation Flow

Understanding the full icon generation flow helps diagnose where the fallback occurs:

1. **EAS Build starts** and reads the app config (app.json or app.config.js/ts) from the project root (determined by `projectRoot` in eas.json or the eas.json directory).
2. **`expo prebuild` runs** (or the EAS equivalent), generating the native iOS project from the config. The `icon` path is resolved relative to the project root.
3. **If the icon file is found**, EAS resizes it to all required iOS icon sizes and writes them into `ios/<PROJECT>/Images.xcassets/AppIcon.appiconset/`.
4. **If the icon file is NOT found**, EAS silently uses the default Expo icon instead, writing the default icon into the AppIcon asset catalog.
5. **Config plugins execute**, potentially modifying the generated native project including asset catalogs.
6. **Xcode builds the IPA** using whatever is in the AppIcon asset catalog.
7. **The IPA is uploaded to App Store Connect** and distributed via TestFlight.

The silent fallback at step 4 is the key design choice that makes this issue hard to diagnose. There is no build error, no warning - just the wrong icon appearing on the device.

---

## Diagnostic Checklist and Recommended Fixes

| Priority | Check | How to Verify | Fix if Failed |
|---|---|---|---|
| 1 | `projectRoot` in eas.json | Open eas.json, confirm `"projectRoot"` points to app dir | Add `"projectRoot": "apps/goodparts-mobile"` to build profile |
| 2 | Icon path resolution | Run `npx expo config --type public`, check `icon` field | Adjust path to be relative to resolved project root |
| 3 | Icon file exists at resolved path | From EAS working dir, verify file at the resolved path | Move icon file or update path |
| 4 | EAS build cache | Was `--clear-cache` used after icon change? | Run `eas build --clear-cache --platform ios` |
| 5 | Dynamic config override | Run `npx expo config --type public`, verify icon in output | Set icon explicitly in app.config.js/ts return value |
| 6 | Config plugin interference | Run `npx expo prebuild --clean` locally, inspect AppIcon.appiconset | Remove or reorder conflicting plugins |
| 7 | `../` in icon path | Check icon path for parent directory references | Move icon within app tree, use `./` paths |
| 8 | TestFlight CDN cache | Wait 24h, reinstall build from TestFlight | No code fix needed; wait for CDN purge |
| 9 | Icon file format | Confirm 1024x1024 PNG, no alpha channel, square | Re-export icon meeting all requirements |

The highest-priority fix for a monorepo is ensuring `projectRoot` is set correctly in `eas.json`. For the `goodparts-mobile` monorepo setup, the likely eas.json should include:

```json
{
  "build": {
    "production": {
      "projectRoot": "apps/goodparts-mobile"
    }
  }
}
```

After making this change, build with `eas build --clear-cache --platform ios` to force a full regeneration.

---

## Synthesis

The default icon appearing on TestFlight in a monorepo Expo SDK 56 app is almost always caused by a path resolution failure during the prebuild step, not by a bug in EAS or Expo itself. The mechanism is straightforward: EAS resolves the `icon` path relative to what it considers the project root, which in a monorepo without `projectRoot` set is the workspace root rather than the app directory. The file is not found at that location, and Expo silently substitutes the default icon rather than failing the build. This is compounded by EAS build caching (which retains the old native project), TestFlight CDN caching (which delays visual confirmation of a fix), and potential config plugin interference (which can overwrite the icon after it is generated).

The three most likely root causes for the specific `goodparts-mobile` scenario, in order of probability:

1. **Missing or incorrect `projectRoot` in eas.json** - causing `./assets/icon.png` to resolve from the workspace root instead of `apps/goodparts-mobile/`. This is the single most probable cause.
2. **EAS build cache retaining the default icon** from a previous build that had the same path resolution issue. Even after fixing the path, a cached build will reuse the old `AppIcon.appiconset`.
3. **A config plugin (likely expo-splash-screen or a custom plugin)** modifying the `Images.xcassets` catalog after prebuild writes the correct icon, or a dynamic `app.config.js/ts` overriding the static `app.json` icon field.

The recommended remediation sequence is: (1) set `projectRoot` in eas.json, (2) build with `--clear-cache`, (3) verify the resolved config with `npx expo config --type public`, (4) run `npx expo prebuild --clean` locally and inspect the generated AppIcon.appiconset, and (5) wait 24 hours after the corrected build reaches TestFlight before confirming the icon is fixed.

---

## References

1. *Splash screen and app icon - Expo Documentation*. https://docs.expo.dev/develop/user-interface/splash-screen-and-app-icon/
2. *app.json / app.config.js - Expo Documentation*. https://docs.expo.dev/versions/latest/config/app/
3. [[2025] Expo App Icon and Splash Screen Tutorial - YouTube](https://www.youtube.com/watch?v=77mVhKiBCsE)
4. *Changes to splash and icon in app.json not reflecting in Expo app*. https://stackoverflow.com/questions/78865691/changes-to-splash-and-icon-in-app-json-not-reflecting-in-expo-app
5. *Expo App Icon Not Updating: How to Resolve? - Stack Overflow*. https://stackoverflow.com/questions/76889006/expo-app-icon-not-updating-how-to-resolve
6. *Expo Splash Screen showing weird light mode splash before ...*. https://www.reddit.com/r/reactnative/comments/1jw2ncm/expo_splash_screen_showing_weird_light_mode/
7. *How to show a full custom splash screen (not the app icon) ...*. https://www.reddit.com/r/expo/comments/1kyffxi/how_to_show_a_full_custom_splash_screen_not_the/
8. *SplashScreen - Expo Documentation*. https://docs.expo.dev/versions/latest/sdk/splash-screen/
9. *Trouble building Expo app with pnpm workspace monorepo ... - Reddit*. https://www.reddit.com/r/expo/comments/1mpzdgb/trouble_building_expo_app_with_pnpm_workspace/
10. [[expo-updates] Not properly handling assets with `../` in ... - GitHub](https://github.com/expo/expo/issues/8423)
11. *Dave Shanfield - Creative Strategy, Branding & Identity - LinkedIn*. http://linkedin.com/in/dshanfield
12. *Set up EAS Build with a monorepo - Expo Documentation*. https://docs.expo.dev/build-reference/build-with-monorepos/
13. *Create a production build for iOS*. https://docs.expo.dev/tutorial/eas/ios-production-build/
14. *Testflight not showing app icon : r/expo*. https://www.reddit.com/r/expo/comments/1fyudyb/testflight_not_showing_app_icon/
15. *Building Fully Native iOS Apps with Expo EAS*. https://swmansion.com/blog/building-fully-native-ios-apps-with-expo-eas-760b5480d7c5/
16. *How to make App Icon variants with Expo - Rhyce.dev*. https://rhyce.dev/blog/how-to-make-app-icon-variants-with-expo
17. *Create an Expo Config Plugin to Fix an Android Build Error - YouTube*. https://www.youtube.com/watch?v=0IZMV9chw78
18. *Config Plugins and native code : r/expo - Reddit*. https://www.reddit.com/r/expo/comments/1jvuo5x/config_plugins_and_native_code/
19. *Is there an expo config mod that can automate adding a file to ios?*. https://www.reddit.com/r/reactnative/comments/1766wj7/is_there_an_expo_config_mod_that_can_automate/
20. *Configure EAS Build with eas.json*. https://docs.expo.dev/build/eas-json/
21. *Configuration with eas.json - Expo Documentation*. https://docs.expo.dev/eas/json/
22. *EAS Build — February Preview Update - DEV Community*. https://dev.to/expoteam/eas-build-february-preview-update-16k5
23. *eas.json Demystified: The Only Guide You Need for EAS ... - Medium*. https://medium.com/@ikrammohdabdul/eas-json-demystified-the-only-guide-you-need-for-eas-build-submit-8b909e96348b
24. *Optimized App Icons in prebuild (without EAS) : r/expo*. https://www.reddit.com/r/expo/comments/1hbwold/optimized_app_icons_in_prebuild_without_eas/
25. *Continuous Native Generation (CNG) - Expo Documentation*. https://docs.expo.dev/workflow/continuous-native-generation/
26. *How to Use Absolute Paths in Expo (and Why You Should)*. https://javascript.plainenglish.io/how-to-use-absolute-paths-in-expo-and-why-you-should-59a2878fec6d
27. *Expo SDK 56 - Expo Changelog*. https://expo.dev/changelog/sdk-56
28. *What's New in Expo SDK 56*. https://medium.com/@onix_react/whats-new-in-expo-sdk-56-63f704fc8426
29. *How to upgrade to Expo SDK 56*. https://expo.dev/blog/upgrading-to-sdk-56
30. *Expo SDK 56 Migration Guide | Faster Builds 2026*. https://www.buildmvpfast.com/blog/expo-sdk-56-migration-faster-ios-builds-expo-router-2026
