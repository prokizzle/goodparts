export type PermissionKey = 'mic';

export interface PermissionItem {
  label: string;
  body: string;
  iconName: string;
  iconFillName: string;
}

const PERMISSIONS_COPY: Record<PermissionKey, PermissionItem> = {
  mic: {
    label: 'Microphone access',
    body: 'GoodParts needs your microphone to record journal entries. Your voice stays on-device and is never stored in the cloud as audio.',
    iconName: 'mic',
    iconFillName: 'micFill',
  },
};

/** Returns the copy definition for the given permission key. */
export function copyForPermission(key: PermissionKey): PermissionItem {
  return PERMISSIONS_COPY[key];
}
