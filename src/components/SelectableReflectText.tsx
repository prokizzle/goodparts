import { useState } from 'react';
import { TextInput, View, type StyleProp, type TextStyle } from 'react-native';
import { Spacing } from '../design-tokens/spacing';
import {
  selectedPhraseFromRange,
  trailheadSubject,
  type ReflectSubjectKind,
} from '../data/reflectSubject';
import { ReflectButton } from './ReflectButton';

interface SelectableReflectTextProps {
  text: string;
  parent: { kind: Extract<ReflectSubjectKind, 'entry' | 'insight'>; id: string };
  style: StyleProp<TextStyle>;
  accessibilityLabel: string;
}

/** Read-only text that exposes a reflection action for the native text selection. */
export function SelectableReflectText({ text, parent, style, accessibilityLabel }: SelectableReflectTextProps) {
  const [selection, setSelection] = useState<{ parentKey: string; text: string; phrase: string } | null>(null);
  const parentKey = `${parent.kind}:${parent.id}`;
  const subject = selection?.parentKey === parentKey && selection.text === text
    ? trailheadSubject(parent, selection.phrase)
    : null;

  return (
    <View>
      <TextInput
        value={text}
        multiline
        readOnly
        showSoftInputOnFocus={false}
        contextMenuHidden={false}
        underlineColorAndroid="transparent"
        scrollEnabled={false}
        textAlignVertical="top"
        accessibilityLabel={accessibilityLabel}
        onSelectionChange={({ nativeEvent: { selection: range } }) => {
          const phrase = selectedPhraseFromRange(text, range.start, range.end);
          setSelection(phrase ? { parentKey, text, phrase } : null);
        }}
        style={[style, { padding: 0, borderWidth: 0, backgroundColor: 'transparent' }]}
      />
      {subject ? <ReflectButton subject={subject} style={{ marginTop: Spacing.sm, alignSelf: 'flex-start' }} /> : null}
    </View>
  );
}
