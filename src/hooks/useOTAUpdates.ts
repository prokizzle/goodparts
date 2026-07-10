import { useEffect } from 'react';
import { AppState } from 'react-native';
import { createUpdateCheckRunner } from '../services/otaUpdates';

/**
 * Checks for OTA updates on mount and whenever the app returns to the
 * foreground. Throttling, timestamps, and fetch policy all live in the
 * tested createUpdateCheckRunner service — this hook is pure AppState wiring.
 */
export function useOTAUpdates(): void {
  useEffect(() => {
    const runner = createUpdateCheckRunner();
    runner.run().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') runner.run().catch(() => {});
    });
    return () => sub.remove();
  }, []);
}
