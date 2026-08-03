import { ProgressView, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

/**
 * The content state pushed into the activity. Mirrors LiveActivityContent minus the
 * fields ActivityKit owns (staleAt is applied at the call site, isTerminal decides
 * whether we update or end).
 *
 * Every string that reaches this type is already neutral by construction. Do NOT add
 * a stage name, entry title or transcript field here: a Lock Screen is readable by
 * anyone near the phone, and this app's whole posture is that what it infers about a
 * user stays private to them.
 */
type EntryProgressProps = {
  label: string;
  progress: number;
};

const EntryProgress = (props: EntryProgressProps, environment: LiveActivityEnvironment) => {
  'widget';
  const percent = `${Math.round(props.progress * 100)}%`;
  // Hardcoded colors, not design tokens: this component runs inside the widget
  // extension process, a separate target that cannot import ThemeContext or reach
  // useTheme (no React tree, no app runtime). `environment.colorScheme` is the only
  // theme signal available here, so light/dark is branched on manually instead.
  const secondaryColor = environment.colorScheme === 'dark' ? '#c9c9c9' : '#6b6b6b';
  return {
    banner: (
      <VStack modifiers={[padding({ all: 12 })]}>
        <Text modifiers={[font({ weight: 'bold' })]}>{props.label}</Text>
        <ProgressView value={props.progress} />
        <Text modifiers={[font({ size: 12 }), foregroundStyle(secondaryColor)]}>{percent}</Text>
      </VStack>
    ),
    minimal: <Text>{percent}</Text>,
  };
};

export default createLiveActivity('EntryProgress', EntryProgress);
