// Jest resolver: Reanimated's own (which wraps Worklets'), plus one Gesture Handler 3 module.
//
// Under Jest, Worklets resolves to its web build. Gesture Handler 3's reanimatedWrapper
// still picks the native installUIRuntimeBindings, which calls Worklets.getUIRuntimeHolder()
// in a microtask. The web build throws there ("getUIRuntimeHolder is not supported on web"),
// and the throw kills the Jest worker of any test that imports gesture-handler or
// @gorhom/bottom-sheet. Resolving that one module to its .web variant (a no-op) keeps the
// rest of Gesture Handler on its native path. src/__tests__/gestureAnimationEnv.test.ts guards it.
const reanimatedResolver = require('react-native-reanimated/jest/resolver');

/** @type {import('jest-resolve').SyncResolver} */
module.exports = (request, options) => {
  if (
    request.endsWith('/installUIRuntimeBindings') &&
    options.basedir.includes('react-native-gesture-handler')
  ) {
    return options.defaultResolver(`${request}.web`, options);
  }
  return reanimatedResolver(request, options);
};
