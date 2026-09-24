import { useEffect } from 'react';
import { startOtaMonitoring } from '../services/otaUpdates';

/**
 * Checks for OTA updates whenever the app returns to the foreground, and reports
 * update failures. All of it lives in the tested startOtaMonitoring service —
 * this hook only ties it to the root layout's lifetime.
 */
export function useOTAUpdates(): void {
  useEffect(() => startOtaMonitoring(), []);
}
