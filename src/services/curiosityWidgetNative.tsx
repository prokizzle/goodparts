import { Text, VStack } from '@expo/ui/swift-ui';
import { widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';
import { curiosityWidgetTimeline, type CuriosityWidgetProps, type CuriosityWidgetSnapshot } from './curiosityWidgetPolicy';

const CuriosityQuestionWidget = (props: CuriosityWidgetProps) => {
  'widget';
  if (props.kind === 'prompt' && props.targetUrl) {
    return <VStack modifiers={[widgetURL(props.targetUrl)]}>
      <Text>The app is curious about…</Text>
      <Text>{props.message}</Text>
    </VStack>;
  }
  return (
    <VStack>
      <Text>The app is curious about…</Text>
      <Text>{props.message}</Text>
    </VStack>
  );
};

export const curiosityQuestionWidget = createWidget<CuriosityWidgetProps>(
  'CuriosityQuestionWidget',
  CuriosityQuestionWidget,
);

export function updateCuriosityQuestionWidget(snapshot: CuriosityWidgetSnapshot): void {
  curiosityQuestionWidget.updateTimeline(curiosityWidgetTimeline(snapshot, new Date()));
}
