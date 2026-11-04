import { detectTestLab, isTestLabSetting } from '../testLabState';

// goodparts-p71g. Play's pre-launch report runs every new build on Firebase Test Lab devices,
// which set the system setting firebase.test.lab to "true".

describe('isTestLabSetting', () => {
  it('counts only the exact value Test Lab sets', () => {
    expect(isTestLabSetting('true')).toBe(true);
  });

  it.each([null, undefined, '', 'false', 'TRUE', ' true', '1', true, 1])('does not count %p', (raw) => {
    expect(isTestLabSetting(raw)).toBe(false);
  });
});

// A real phone's constants (synthetic values in Android's format), and the pre-launch robot's
// emulated OnePlus 8 Pro as GOO-1112 triaged it.
const PHONE = { Fingerprint: 'google/oriole/oriole:14/AP2A.240805.005/12025142:user/release-keys', Model: 'Pixel 6', Brand: 'google' };
const ROBOT = { Fingerprint: 'OnePlus/OnePlus8Pro/OnePlus8Pro:11/QKR1.191246.002/2210061200:userdebug/dev-keys', Model: 'OnePlus8Pro', Brand: 'OnePlus' };
const EMULATOR = { Model: 'sdk_gphone64_arm64', Brand: 'google' };
const noModule = () => { throw new Error('no module'); };

describe('detectTestLab', () => {
  it('reads the setting on Android', () => {
    const read = jest.fn(() => 'true');
    expect(detectTestLab('android', read, PHONE)).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('is a person’s device when the setting is absent', () => {
    expect(detectTestLab('android', () => null, PHONE)).toBe(false);
  });

  it('never reads on iOS, which has no such setting', () => {
    const read = jest.fn(() => 'true');
    expect(detectTestLab('ios', read, ROBOT)).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it('is a person’s device when the read throws, so the app keeps its cloud features', () => {
    expect(detectTestLab('android', noModule, PHONE)).toBe(false);
  });

  it('knows the pre-launch robot on a binary without the module', () => {
    expect(detectTestLab('android', noModule, ROBOT)).toBe(true);
  });

  it('does not count a developer’s emulator without the setting', () => {
    expect(detectTestLab('android', () => null, EMULATOR)).toBe(false);
    expect(detectTestLab('android', noModule, EMULATOR)).toBe(false);
  });
});
