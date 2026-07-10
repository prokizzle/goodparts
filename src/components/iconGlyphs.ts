export type GoodPartsIconName =
  | 'activity' | 'alert' | 'bell' | 'book' | 'calendar'
  | 'check' | 'chevronLeft' | 'chevronRight' | 'close' | 'cloud'
  | 'compass' | 'feather' | 'flame' | 'gear' | 'hourglass'
  | 'layers' | 'lightbulb' | 'link' | 'lock' | 'merge'
  | 'mic' | 'micFill' | 'moon' | 'pause' | 'paw' | 'pencil'
  | 'people' | 'pin' | 'refresh' | 'search' | 'sparkles' | 'spinner'
  | 'stop' | 'sun' | 'tag' | 'wave' | 'wifiOff';

// paw (pet) + pin (place) back the non-person mention kinds (GOO-328). The exact
// glyphs are placeholders pending design confirmation.
export const GLYPHS: Record<GoodPartsIconName, string> = {
  activity: '◴', alert: '!', bell: '♪', book: '▣', calendar: '▦',
  check: '✓', chevronLeft: '‹', chevronRight: '›', close: '✕', cloud: '☁',
  compass: '◎', feather: '✧', flame: '▲', gear: '⚙', hourglass: '◷',
  layers: '▥', lightbulb: '★', link: '∞', lock: '⚿', merge: '⨁',
  mic: '○', micFill: '●', moon: '☾', pause: 'Ⅱ', paw: '❈', pencil: '✎',
  people: '◉', pin: '⌖', refresh: '↻', search: '⌕', sparkles: '✺', spinner: '◌',
  stop: '■', sun: '☀', tag: '◇', wave: '~', wifiOff: '⌁',
};
