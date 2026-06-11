import { copyForPermission } from '../permissionsCopy';

describe('copyForPermission', () => {
  it('returns the mic copy item', () => {
    const item = copyForPermission('mic');
    expect(item.label).toBe('Microphone access');
    expect(item.body).toContain('microphone');
    expect(item.iconName).toBe('mic');
    expect(item.iconFillName).toBe('micFill');
  });
});
