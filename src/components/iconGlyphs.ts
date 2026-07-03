export type GoodPartsIconName =
  | 'activity' | 'alert' | 'bell' | 'book' | 'calendar'
  | 'check' | 'chevronLeft' | 'chevronRight' | 'close' | 'cloud'
  | 'compass' | 'feather' | 'flame' | 'gear' | 'hourglass'
  | 'layers' | 'lightbulb' | 'link' | 'lock' | 'merge'
  | 'mic' | 'micFill' | 'moon' | 'pause' | 'pencil'
  | 'people' | 'refresh' | 'search' | 'sparkles' | 'spinner'
  | 'stop' | 'sun' | 'tag' | 'wave' | 'wifiOff';

export const GLYPHS: Record<GoodPartsIconName, string> = {
  activity: '◴', alert: '!', bell: '♪', book: '▣', calendar: '▦',
  check: '✓', chevronLeft: '‹', chevronRight: '›', close: '✕', cloud: '☁',
  compass: '◎', feather: '✧', flame: '▲', gear: '⚙', hourglass: '◷',
  layers: '▥', lightbulb: '★', link: '∞', lock: '⚿', merge: '⨁',
  mic: '○', micFill: '●', moon: '☾', pause: 'Ⅱ', pencil: '✎',
  people: '◉', refresh: '↻', search: '⌕', sparkles: '✺', spinner: '◌',
  stop: '■', sun: '☀', tag: '◇', wave: '~', wifiOff: '⌁',
};
