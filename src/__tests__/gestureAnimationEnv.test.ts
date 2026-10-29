// Toolchain guard for the gesture/animation stack, not a behaviour test.
//
// react-native-worklets ships `.native.ts` module variants that touch the native
// binding at import time. Under jest those resolve and blow up before any test body
// runs, with an opaque failure that names neither jest config nor the import that
// triggered it:
//
//   TypeError: Cannot read properties of undefined (reading 'loadUnpackers')
//     at loadUnpackers (react-native-worklets/src/WorkletsModule/NativeWorklets.native.ts)
//
// The fix is jest.resolver.js, wired as `jest.resolver` in package.json:
//
//   "resolver": "<rootDir>/jest.resolver.js"
//
// It wraps Reanimated's resolver, which wraps worklets'. That strips `native` from the
// resolvable extensions for worklets (and Reanimated's web-only modules), so jest picks
// the JS implementation. It also sends Gesture Handler 3's installUIRuntimeBindings to its
// .web no-op, which otherwise throws from a microtask and kills the jest worker. This test exists so that removing that line fails loudly here
// — pointing straight at the cause — instead of failing in whichever component test
// first imports a bottom sheet, where the error looks like a bug in the component.
import BottomSheet from '@gorhom/bottom-sheet';
import Animated from 'react-native-reanimated';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';

describe('gesture/animation test environment', () => {
  it('imports @gorhom/bottom-sheet, reanimated and gesture-handler without a native binding', () => {
    // Importing at all is the assertion — these throw at module scope when the
    // worklets resolver is missing, so reaching this line already proves the setup.
    expect(BottomSheet).toBeDefined();
    expect(Animated).toBeDefined();
    expect(GestureDetector).toBeDefined();
    expect(GestureHandlerRootView).toBeDefined();
  });
});
