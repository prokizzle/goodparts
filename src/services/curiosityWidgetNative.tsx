import { Circle, HStack, Image, Link, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  kerning,
  lineLimit,
  minimumScaleFactor,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { curiosityWidgetTimeline, type CuriosityWidgetProps, type CuriosityWidgetSnapshot } from './curiosityWidgetPolicy';

/**
 * GOO-1118. The 'widget' directive turns this function into source text that the extension runs
 * on its own, with only @expo/ui's views and modifiers in scope. So it reads nothing from this
 * module: the palette is copied from design-tokens/colors.ts, and every branch lives inline.
 *
 * Props from an older bundle carry no `state`, `readUrl` or `footer`; they still draw, as the
 * question (with the whole widget recording) or as a plain line.
 */
const CuriosityQuestionWidget = (props: CuriosityWidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const env = environment as WidgetEnvironment & { showsContainerBackground?: boolean };
  const medium = /medium/i.test(String(env.widgetFamily ?? ''));
  const dark = /dark/.test(String(env.colorScheme ?? ''));
  // Tinted and clear Home Screens (accented) and StandBy at night (vibrant) paint one tone.
  const tinted = /accented|vibrant/.test(String(env.widgetRenderingMode ?? ''));
  // StandBy and clear Home Screens draw no container background, so the type carries the widget.
  // expo-widgets 57 passes showsWidgetContainerBackground under this key (ios/Widgets/Utils.swift),
  // but its WidgetEnvironment type leaves it out, hence the widened type above.
  const bare = env.showsContainerBackground === false;
  const palette = dark
    ? { canvas: '#1a1e18', eyebrow: '#c4ad88', text: '#e8e4de', secondary: '#9da89a', mic: '#a8b5a0', onMic: '#1a1e18' }
    : { canvas: '#f4f1ec', eyebrow: '#80582f', text: '#2e3b2a', secondary: '#586552', mic: '#3f5038', onMic: '#ffffff' };
  const paint = (hex: string, level: 'primary' | 'secondary') =>
    foregroundStyle(tinted ? { type: 'hierarchical', style: level } : hex);
  const state = props.state ?? (props.kind === 'prompt' && props.targetUrl ? 'question' : 'waiting');
  const questionSize = medium ? 20 : bare ? 20 : 17;

  const eyebrow = (
    <Text modifiers={[font({ size: 11, weight: 'semibold' }), kerning(1.5), paint(palette.eyebrow, 'secondary')]}>
      TODAY&apos;S QUESTION
    </Text>
  );
  const line = (
    <Text
      modifiers={[
        font({ design: 'serif', size: state === 'question' ? questionSize : 17 }),
        lineLimit(state === 'question' ? (medium ? 3 : 4) : 3),
        minimumScaleFactor(0.85),
        paint(palette.text, 'primary'),
      ]}>
      {props.message}
    </Text>
  );
  const footer = props.footer ? (
    <HStack spacing={4}>
      <Text modifiers={[font({ size: 13, weight: 'medium' }), paint(palette.secondary, 'secondary')]}>{props.footer}</Text>
      {props.footerUrl ? (
        <Image systemName="chevron.right" size={10} modifiers={[paint(palette.secondary, 'secondary')]} />
      ) : null}
    </HStack>
  ) : null;
  const root = (rootTarget: string | undefined) => [
    frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
    containerBackground(palette.canvas, 'widget'),
    ...(rootTarget ? [widgetURL(rootTarget)] : []),
  ];

  if (state === 'locked') {
    return (
      <VStack alignment="leading" spacing={8} modifiers={root(undefined)}>
        {eyebrow}
        <Spacer />
        <HStack spacing={6}>
          <Image systemName="lock.fill" size={13} modifiers={[paint(palette.secondary, 'secondary')]} />
          {line}
        </HStack>
      </VStack>
    );
  }

  if (state !== 'question') {
    // Off links to the widget's setting; waiting opens the app. Neither holds a prompt.
    return (
      <VStack alignment="leading" spacing={8} modifiers={root(props.footerUrl)}>
        {eyebrow}
        {line}
        <Spacer />
        {footer}
      </VStack>
    );
  }

  const micGlyph = (size: number, color: string) => (
    <Image
      systemName="mic.fill"
      size={size}
      modifiers={[paint(color, 'primary'), widgetAccentedRenderingMode('accented')]}
    />
  );

  if (!medium) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={root(props.targetUrl)}>
        {eyebrow}
        {line}
        <Spacer />
        <HStack>
          <Spacer />
          {micGlyph(16, palette.mic)}
        </HStack>
      </VStack>
    );
  }

  // Medium has two targets: the question opens it to read, the mic opens it recording. The
  // root keeps the recording target, as before, for props with no read target.
  const question = (
    <VStack alignment="leading" spacing={6}>
      {eyebrow}
      {line}
      <Spacer />
    </VStack>
  );
  const mic = tinted || bare ? (
    micGlyph(22, palette.mic)
  ) : (
    <ZStack modifiers={[frame({ width: 44, height: 44 })]}>
      <Circle modifiers={[foregroundStyle(palette.mic)]} />
      {micGlyph(18, palette.onMic)}
    </ZStack>
  );
  return (
    <HStack alignment="center" spacing={12} modifiers={root(props.targetUrl)}>
      {props.readUrl ? <Link destination={props.readUrl}>{question}</Link> : question}
      <Spacer />
      {props.targetUrl ? (
        <Link destination={props.targetUrl} modifiers={[accessibilityLabel('Record: ' + props.message)]}>{mic}</Link>
      ) : (
        mic
      )}
    </HStack>
  );
};

export const curiosityQuestionWidget = createWidget<CuriosityWidgetProps>(
  'CuriosityQuestionWidget',
  CuriosityQuestionWidget,
);

export function updateCuriosityQuestionWidget(snapshot: CuriosityWidgetSnapshot): void {
  curiosityQuestionWidget.updateTimeline(curiosityWidgetTimeline(snapshot, new Date()));
}
