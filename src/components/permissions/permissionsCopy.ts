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
    body: 'GoodParts needs your microphone to record journal entries. Recordings are transcribed into text and the audio is never used to train AI.',
    iconName: 'mic',
    iconFillName: 'micFill',
  },
};

/** Returns the copy definition for the given permission key. */
export function copyForPermission(key: PermissionKey): PermissionItem {
  return PERMISSIONS_COPY[key];
}
