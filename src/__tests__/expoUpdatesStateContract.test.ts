import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The expo-updates surface that OTA failure reporting depends on (GOO-533).
 *
 * `startOtaMonitoring` (src/services/otaUpdates.ts) reads the native updates state machine
 * through `latestContext` and `addUpdatesStateChangeListener`. Both are exported from the
 * package index but marked `@hidden` in expo-updates' own typings, so an SDK upgrade could drop
 * them without a changelog entry. The unit tests mock expo-updates and would keep passing, and
 * the reporting would go quiet with no signal. That is exactly the failure this ticket exists to
 * make visible. The public alternative, `useUpdates()`, re-renders its caller on every state
 * change, and its caller would be the root layout.
 *
 * Asserted statically against the installed typings, following `secureStoreOptionsContract.test.ts`.
 */

const BUILD = join(__dirname, '../../node_modules/expo-updates/build');

describe('expo-updates state machine surface', () => {
  it('exports the state listener and the latest context from the package index', () => {
    const index = readFileSync(join(BUILD, 'index.d.ts'), 'utf8');
    expect(index).toContain("export * from './UpdatesEmitter';");

    const emitter = readFileSync(join(BUILD, 'UpdatesEmitter.d.ts'), 'utf8');
    expect(emitter).toMatch(/export declare let latestContext: UpdatesNativeStateMachineContext;/);
    expect(emitter).toMatch(/export declare const addUpdatesStateChangeListener: \(listener: \(event: UpdatesNativeStateChangeEvent\) => void\)/);
  });

  it('carries the check and download errors on the state machine context', () => {
    const types = readFileSync(join(BUILD, 'Updates.types.d.ts'), 'utf8');
    expect(types).toMatch(/checkError\?: Error;/);
    expect(types).toMatch(/downloadError\?: Error;/);
  });
});
