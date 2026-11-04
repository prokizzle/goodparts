let mockOs = 'android';
let mockConstants: Record<string, string> = { Model: 'Pixel 6', Brand: 'google' };
const mockSetting = jest.fn((): unknown => 'true');
const mockRequire = jest.fn((name: string) => {
  if (name !== 'TestLab') throw new Error(`unexpected module ${name}`);
  return { testLabSetting: () => mockSetting() };
});

// Only Platform.OS and requireNativeModule are replaced; see insightSpeech.test.ts for why a
// Proxy rather than a spread.
jest.mock('react-native', () => {
  const actual = jest.requireActual('react-native');
  return new Proxy(actual, {
    get: (target, prop) => {
      if (prop === 'Platform') {
        return new Proxy(Reflect.get(target, prop), {
          get: (platform, key) => {
            if (key === 'OS') return mockOs;
            if (key === 'constants') return mockConstants;
            return Reflect.get(platform, key);
          },
        });
      }
      return Reflect.get(target, prop);
    },
  });
});
jest.mock('expo-modules-core', () => {
  const actual = jest.requireActual('expo-modules-core');
  return new Proxy(actual, {
    get: (target, prop) => (prop === 'requireNativeModule' ? (name: string) => mockRequire(name) : Reflect.get(target, prop)),
  });
});

function load(): typeof import('../testLab') {
  return require('../testLab');
}

beforeEach(() => {
  jest.resetModules();
  mockOs = 'android';
  mockConstants = { Model: 'Pixel 6', Brand: 'google' };
  mockSetting.mockReset();
  mockSetting.mockReturnValue('true');
  mockRequire.mockClear();
});

it('knows a Test Lab device', () => {
  expect(load().runsOnTestLab()).toBe(true);
});

it('knows a person’s device', () => {
  mockSetting.mockReturnValue(null);
  expect(load().runsOnTestLab()).toBe(false);
});

it('reads the setting once per launch', () => {
  const { runsOnTestLab } = load();
  runsOnTestLab();
  runsOnTestLab();
  expect(mockRequire).toHaveBeenCalledTimes(1);
  expect(mockSetting).toHaveBeenCalledTimes(1);
});

it('never loads the module on iOS', () => {
  mockOs = 'ios';
  expect(load().runsOnTestLab()).toBe(false);
  expect(mockRequire).not.toHaveBeenCalled();
});

it('treats a binary without the module as a person’s device', () => {
  mockRequire.mockImplementationOnce(() => { throw new Error('Cannot find native module'); });
  expect(load().runsOnTestLab()).toBe(false);
});

it('knows the pre-launch robot from its build on a binary without the module', () => {
  mockRequire.mockImplementationOnce(() => { throw new Error('Cannot find native module'); });
  mockConstants = { Model: 'OnePlus8Pro', Brand: 'OnePlus' };
  expect(load().runsOnTestLab()).toBe(true);
});
