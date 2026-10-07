export type GoodPartsIconName =
  | 'activity' | 'add' | 'alert' | 'bell' | 'book' | 'calendar'
  | 'check' | 'chevronLeft' | 'chevronRight' | 'close' | 'cloud'
  | 'compass' | 'feather' | 'flame' | 'gear' | 'hourglass' | 'info'
  | 'layers' | 'lightbulb' | 'link' | 'lock' | 'merge' | 'more'
  | 'mic' | 'micFill' | 'moon' | 'pause' | 'paw' | 'pencil'
  | 'people' | 'pin' | 'refresh' | 'remove' | 'search' | 'sparkles' | 'speaker' | 'spinner'
  | 'stop' | 'sun' | 'tag' | 'wave' | 'wifiOff';

/** GOO-447: every GoodParts icon resolves to a BUNDLED Ionicons glyph — the
 *  old table mapped names to raw Unicode dingbats rendered as platform text,
 *  so every icon changed shape between iOS, Android and OS versions (the mic
 *  was a filled circle). Outline variants carry the app's calm register;
 *  filled forms only where the state is the point (micFill, stop, pause).
 *  iconGlyphs.test.ts checks every value against the shipped glyphmap, so a
 *  typo'd or removed name fails CI instead of rendering a "?" box. */
export const IONICON_NAMES: Record<GoodPartsIconName, string> = {
  activity: 'pulse',
  add: 'add',
  alert: 'alert-circle-outline',
  bell: 'notifications-outline',
  book: 'book-outline',
  calendar: 'calendar-outline',
  check: 'checkmark',
  chevronLeft: 'chevron-back',
  chevronRight: 'chevron-forward',
  close: 'close',
  cloud: 'cloud-outline',
  compass: 'compass-outline',
  feather: 'rose-outline',
  flame: 'flame-outline',
  gear: 'settings-outline',
  hourglass: 'hourglass-outline',
  info: 'information-circle-outline',
  layers: 'layers-outline',
  lightbulb: 'bulb-outline',
  link: 'infinite',
  lock: 'lock-closed-outline',
  merge: 'git-merge-outline',
  more: 'ellipsis-horizontal',
  mic: 'mic-outline',
  micFill: 'mic',
  moon: 'moon-outline',
  pause: 'pause',
  paw: 'paw-outline',
  pencil: 'pencil-outline',
  people: 'people-outline',
  pin: 'location-outline',
  refresh: 'refresh',
  remove: 'remove',
  search: 'search-outline',
  sparkles: 'sparkles-outline',
  speaker: 'volume-high-outline',
  spinner: 'sync-outline',
  stop: 'stop',
  sun: 'sunny-outline',
  tag: 'pricetag-outline',
  wave: 'water-outline',
  wifiOff: 'cloud-offline-outline',
};
