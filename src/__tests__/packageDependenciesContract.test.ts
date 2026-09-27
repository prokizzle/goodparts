// GOO-503: react-native-purchases-ui was declared but never imported — every
// build carried RevenueCatUI's native code (Jetpack Compose on Android,
// SwiftUI on iOS) for nothing. The paywall is hand-built (PaywallView.tsx)
// against the provider context, so the UI package has no call sites to grow
// back from silently; this contract keeps the dependency out until a real
// import lands alongside a deliberate re-add.
import pkg from '../../package.json';

describe('package dependency contract (GOO-503)', () => {
  const allDeclared = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
  } as Record<string, string>;

  it('does not declare react-native-purchases-ui', () => {
    expect(Object.keys(allDeclared)).not.toContain('react-native-purchases-ui');
  });

  it('still declares react-native-purchases — the SDK the app actually imports', () => {
    expect(Object.keys(pkg.dependencies)).toContain('react-native-purchases');
  });

  it('declares posthog-react-native and not an unscoped lookalike', () => {
    expect(Object.keys(pkg.dependencies)).toContain('posthog-react-native');
    expect(Object.keys(allDeclared)).not.toContain('@posthog/react-native');
  });
});
