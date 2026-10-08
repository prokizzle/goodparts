import { fireEvent, render, screen } from '@testing-library/react-native';

import { CollectionConsentNote, CollectionConsentNoteAuto } from '../CollectionConsentNote';
import { COLLECTION_NOTE_COPY } from '../collectionNoteCopy';
import { CONSENT_ROW_LABEL } from '../consentToggleCopy';
import type { CollectionGrantGate } from '../../../hooks/useCollectionGrant';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
const mockGate = jest.fn();
jest.mock('../../../hooks/useCollectionGrant', () => ({ useCollectionGrant: () => mockGate() }));

function gate(over: Partial<CollectionGrantGate> = {}): CollectionGrantGate {
  return {
    status: 'missing',
    check: jest.fn().mockResolvedValue('missing'),
    grant: jest.fn().mockResolvedValue(true),
    granting: false,
    grantFailed: false,
    ...over,
  };
}

const collectionSwitch = () => screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection });

describe('CollectionConsentNote', () => {
  it.each(['granted', 'checking'] as const)('shows nothing while the grant is %s', async (status) => {
    await render(<CollectionConsentNote gate={gate({ status })} />);
    expect(screen.queryByTestId('collection-consent-note')).toBeNull();
  });

  it('with no grant, says nothing was sent and offers the collection switch, off', async () => {
    await render(<CollectionConsentNote gate={gate()} />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy();
    expect(collectionSwitch().props.value).toBe(false);
  });

  it('turning the switch on grants; turning it off does nothing', async () => {
    const g = gate();
    await render(<CollectionConsentNote gate={g} />);
    await fireEvent(collectionSwitch(), 'valueChange', false);
    expect(g.grant).not.toHaveBeenCalled();
    await fireEvent(collectionSwitch(), 'valueChange', true);
    expect(g.grant).toHaveBeenCalledTimes(1);
  });

  it('holds the switch on while the grant is written, and says when it failed', async () => {
    const { rerender } = await render(<CollectionConsentNote gate={gate({ granting: true })} />);
    expect(collectionSwitch().props.value).toBe(true);
    expect(collectionSwitch().props.disabled).toBe(true);
    await rerender(<CollectionConsentNote gate={gate({ grantFailed: true })} />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.grantFailed)).toBeTruthy();
  });

  it('takes the recording line on a parked take', async () => {
    await render(<CollectionConsentNote gate={gate()} missingMessage={COLLECTION_NOTE_COPY.missingRecording} />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.missingRecording)).toBeTruthy();
  });

  it('when the grant cannot be checked, says nothing was sent and offers to check again, with no switch', async () => {
    const g = gate({ status: 'unknown' });
    await render(<CollectionConsentNote gate={g} />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.unknown)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: COLLECTION_NOTE_COPY.retry }));
    expect(g.check).toHaveBeenCalledTimes(1);
  });
});

describe('CollectionConsentNoteAuto', () => {
  it('shows the note from its own gate', async () => {
    mockGate.mockReturnValue(gate());
    await render(<CollectionConsentNoteAuto />);
    expect(collectionSwitch()).toBeTruthy();
    mockGate.mockReturnValue(gate({ status: 'granted' }));
    await render(<CollectionConsentNoteAuto />);
  });
});
