import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { SelectableReflectText } from '../SelectableReflectText';

jest.mock('../ReflectButton', () => {
  const ReactMock = require('react');
  const { Text: MockText } = jest.requireActual('react-native');
  return {
    ReflectButton: ({ subject }: { subject: { kind: string; parentKind: string; parentId: string; phrase: string } }) =>
      ReactMock.createElement(
        MockText,
        { accessibilityLabel: 'reflect action' },
        `${subject.kind}:${subject.parentKind}:${subject.parentId}:${subject.phrase}`,
      ),
  };
});

describe('SelectableReflectText', () => {
  it('offers reflection for the selected phrase without changing the source text', async () => {
    const view = await render(
      <SelectableReflectText
        text="The wordless fear sat quietly."
        parent={{ kind: 'entry', id: 'entry-7' }}
        style={{}}
        accessibilityLabel="Transcript"
      />,
    );

    await fireEvent(view.getByLabelText('Transcript'), 'selectionChange', {
      nativeEvent: { selection: { start: 4, end: 13 } },
    });

    expect(view.getByLabelText('reflect action').props.children).toBe('trailhead:entry:entry-7:wordless');
    expect(view.getByLabelText('Transcript').props.value).toBe('The wordless fear sat quietly.');
  });

  it('preserves caller-provided text spacing', async () => {
    const view = await render(
      <SelectableReflectText
        text="Transcript"
        parent={{ kind: 'entry', id: 'entry-7' }}
        style={{ marginHorizontal: 16 }}
        accessibilityLabel="Transcript"
      />,
    );

    expect(view.getByLabelText('Transcript').props.style).toContainEqual(
      expect.objectContaining({ marginHorizontal: 16 }),
    );
  });
});
