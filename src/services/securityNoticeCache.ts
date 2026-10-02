/**
 * The in-app security notice's copy on the device (GOO-913), so the banner outlives a restart:
 * a launch with no network still shows the last notice this account had not acknowledged, and an
 * acknowledgement tapped offline is still owed after the app is killed.
 *
 * One key, for one account: a copy saved for another account is never shown and is removed when
 * read. The server's answer always replaces it (securityNoticeState). Storage failures leave a
 * breadcrumb and never throw; without the copy the banner simply waits for the network, as it
 * did before.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { addAppBreadcrumb } from './sentry';
import type { StoredSecurityNotice } from './securityNoticeState';
import type { SecurityNotice } from '../supabase/securityNoticeRpc';

export const SECURITY_NOTICE_CACHE_KEY = 'goodparts:security-notice';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseNotice(value: unknown): SecurityNotice | null {
  if (!isRecord(value)) return null;
  const { id, title, body, severity, url } = value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) return null;
  if (!isText(title) || !isText(body) || typeof severity !== 'string') return null;
  if (url !== null && typeof url !== 'string') return null;
  // Only an unacknowledged notice is ever stored.
  return { id, title, body, severity, url, ackedAt: null };
}

/** The stored copy when it is this account's and well formed, else null. Device storage is not trusted. */
export function parseStoredSecurityNotice(raw: string | null, uid: string): StoredSecurityNotice | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.uid !== uid || typeof value.pendingAck !== 'boolean') return null;
  const notice = parseNotice(value.notice);
  return notice ? { notice, pendingAck: value.pendingAck } : null;
}

function noteFailure(action: 'read' | 'save' | 'clear', error: unknown): void {
  addAppBreadcrumb(
    'security-notice',
    `stored notice: ${action} failed`,
    { error: error instanceof Error ? error.message : String(error) },
    'warning',
  );
}

export async function readStoredSecurityNotice(uid: string): Promise<StoredSecurityNotice | null> {
  try {
    const raw = await AsyncStorage.getItem(SECURITY_NOTICE_CACHE_KEY);
    const stored = parseStoredSecurityNotice(raw, uid);
    // Another account's copy, or one this build cannot read, is never shown: drop it.
    if (raw !== null && stored === null) await AsyncStorage.removeItem(SECURITY_NOTICE_CACHE_KEY);
    return stored;
  } catch (error) {
    noteFailure('read', error);
    return null;
  }
}

export async function saveStoredSecurityNotice(uid: string, stored: StoredSecurityNotice): Promise<void> {
  try {
    await AsyncStorage.setItem(SECURITY_NOTICE_CACHE_KEY, JSON.stringify({ uid, ...stored }));
  } catch (error) {
    noteFailure('save', error);
  }
}

export async function clearStoredSecurityNotice(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SECURITY_NOTICE_CACHE_KEY);
  } catch (error) {
    noteFailure('clear', error);
  }
}
