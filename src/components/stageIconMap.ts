import type { GoodPartsIconName } from './GoodPartsIcon';

/** Maps pipeline stage icon keys to GoodParts icon names. */
export const STAGE_ICON_MAP: Record<string, GoodPartsIconName> = {
  alert: 'alert',
  bell: 'bell',
  book: 'book',
  calendar: 'calendar',
  check: 'check',
  cloud: 'cloud',
  compass: 'compass',
  feather: 'feather',
  hourglass: 'hourglass',
  layers: 'layers',
  lightbulb: 'lightbulb',
  link: 'link',
  merge: 'merge',
  mic: 'micFill',
  'mic-fill': 'micFill',
  people: 'people',
  refresh: 'refresh',
  sparkles: 'sparkles',
  spinner: 'spinner',
  tag: 'tag',
  wave: 'wave',
  'wifi-off': 'wifiOff',
};

/** Resolve a stage icon key to its GoodParts icon name, falling back to 'sparkles'. */
export function resolveStageIcon(iconKey: string): GoodPartsIconName {
  return STAGE_ICON_MAP[iconKey] || 'sparkles';
}
