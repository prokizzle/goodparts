import { Text, type StyleProp, type TextStyle } from 'react-native';
import { Colors } from '../design-tokens/colors';

export type GoodPartsIconName =
  | 'activity'
  | 'alert'
  | 'bell'
  | 'book'
  | 'calendar'
  | 'check'
  | 'chevronRight'
  | 'cloud'
  | 'compass'
  | 'feather'
  | 'flame'
  | 'gear'
  | 'hourglass'
  | 'layers'
  | 'lightbulb'
  | 'link'
  | 'merge'
  | 'mic'
  | 'micFill'
  | 'pause'
  | 'pencil'
  | 'people'
  | 'refresh'
  | 'search'
  | 'sparkles'
  | 'spinner'
  | 'stop'
  | 'tag'
  | 'wave'
  | 'wifiOff';

const GLYPHS: Record<GoodPartsIconName, string> = {
  activity: '◴',
  alert: '!',
  bell: '♪',
  book: '▣',
  calendar: '▦',
  check: '✓',
  chevronRight: '›',
  cloud: '☁',
  compass: '◎',
  feather: '✧',
  flame: '▲',
  gear: '⚙',
  hourglass: '◷',
  layers: '▦',
  lightbulb: '★',
  link: '∞',
  merge: '⨁',
  mic: '○',
  micFill: '●',
  pause: 'Ⅱ',
  pencil: '✎',
  people: '◉',
  refresh: '↻',
  search: '⌕',
  sparkles: '✺',
  spinner: '◌',
  stop: '■',
  tag: '◇',
  wave: '~',
  wifiOff: '⌁',
};

interface Props {
  name: GoodPartsIconName;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}

export function GoodPartsIcon({ name, size = 18, color = Colors.textPrimary, style }: Props) {
  return (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[
        {
          color,
          fontSize: size,
          fontWeight: '700',
          lineHeight: Math.ceil(size * 1.15),
          textAlign: 'center',
        },
        style,
      ]}
    >
      {GLYPHS[name]}
    </Text>
  );
}
