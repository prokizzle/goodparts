import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { TranscriptionConsentModal } from '../TranscriptionConsentModal';

jest.mock('../../../theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      textPrimary: '#222',
      textSecondary: '#555',
      primary: '#3f5038',
      textOnPrimary: '#fff',
      surfaceCard: '#fff',
    },
  }),
}));

interface Props {
  visible: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

function render(props: Props): TestRenderer.ReactTestRenderer {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<TranscriptionConsentModal {...props} />);
  });
  return renderer;
}

describe('TranscriptionConsentModal', () => {
  it('fires onAccept (not onDecline) when the accept button is pressed', () => {
    const onAccept = jest.fn();
    const onDecline = jest.fn();
    const renderer = render({ visible: true, onAccept, onDecline });
    const btn = renderer.root.findByProps({ accessibilityLabel: 'Use cloud transcription' });
    act(() => {
      btn.props.onPress();
    });
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).not.toHaveBeenCalled();
  });

  it('fires onDecline (not onAccept) when the decline button is pressed', () => {
    const onAccept = jest.fn();
    const onDecline = jest.fn();
    const renderer = render({ visible: true, onAccept, onDecline });
    const btn = renderer.root.findByProps({ accessibilityLabel: 'Keep transcription on device' });
    act(() => {
      btn.props.onPress();
    });
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });
});
