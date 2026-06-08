export type GoodPartsIconName =
  | 'activity' | 'alert' | 'bell' | 'book' | 'calendar'
  | 'check' | 'chevronRight' | 'cloud' | 'compass' | 'feather'
  | 'flame' | 'gear' | 'hourglass' | 'layers' | 'lightbulb'
  | 'link' | 'merge' | 'mic' | 'micFill' | 'pause' | 'pencil'
  | 'people' | 'refresh' | 'search' | 'sparkles' | 'spinner'
  | 'stop' | 'tag' | 'wave' | 'wifiOff';

export const GLYPHS: Record<GoodPartsIconName, string> = {
  activity: '◴', alert: '!', bell: '♪', book: '▣', calendar: '▦',
  check: '✓', chevronRight: '›', cloud: '☁', compass: '◎', feather: '✧',
  flame: '▲', gear: '⚙', hourglass: '◷', layers: '▦', lightbulb: '★',
  link: '∞', merge: '⨁', mic: '○', micFill: '●', pause: 'Ⅱ',
  pencil: '✎', people: '◉', refresh: '↻', search: '⌕', sparkles: '✺',
  spinner: '◌', stop: '■', tag: '◇', wave: '~', wifiOff: '⌁',
};
