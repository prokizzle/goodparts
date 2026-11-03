import { Platform } from 'react-native';
import { modalTopInset } from '../modalTopInset';

// goodparts-acg: one decision per platform and presentation. 59 is a Dynamic Island window inset.
const WINDOW_TOP = 59;

afterEach(() => jest.restoreAllMocks());

describe('modalTopInset', () => {
  it('gives an iOS page sheet no top inset: the sheet already starts below the status bar', () => {
    expect(modalTopInset(WINDOW_TOP, 'pageSheet', 'ios')).toBe(0);
  });

  it('gives an iOS full-screen modal the whole window inset', () => {
    expect(modalTopInset(WINDOW_TOP, 'fullScreen', 'ios')).toBe(WINDOW_TOP);
  });

  it('gives Android the whole window inset in both presentations: pageSheet is full screen there', () => {
    expect(modalTopInset(WINDOW_TOP, 'pageSheet', 'android')).toBe(WINDOW_TOP);
    expect(modalTopInset(WINDOW_TOP, 'fullScreen', 'android')).toBe(WINDOW_TOP);
  });

  it('reads the running platform when none is passed', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(modalTopInset(WINDOW_TOP, 'pageSheet')).toBe(0);
    jest.replaceProperty(Platform, 'OS', 'android');
    expect(modalTopInset(WINDOW_TOP, 'pageSheet')).toBe(WINDOW_TOP);
  });
});
