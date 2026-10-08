import { fireEvent, render, screen } from '@testing-library/react-native';

import { CollectionGrantNote } from '../CollectionGrantNote';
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
    status: 'checking',
    check: jest.fn().mockResolvedValue('missing'),
    grant: jest.fn().mockResolvedValue(true),
    granting: false,
    grantFailed: false,
    ...over,
  };
}

const collectionSwitch = () => screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection });

beforeEach(() => {
  mockGate.mockReset();
});

describe('CollectionGrantNote (pinned contract v2 API)', () => {
  it('renders nothing for granted, whatever its own gate says', async () => {
    mockGate.mockReturnValue(gate({ status: 'missing' }));
    await render(<CollectionGrantNote status="granted" />);
    expect(screen.queryByTestId('collection-consent-note')).toBeNull();
  });

  it('shows the note and switch for the status it is given, not its own gate’s', async () => {
    mockGate.mockReturnValue(gate({ status: 'checking' }));
    await render(<CollectionGrantNote status="missing" />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy();
    expect(collectionSwitch().props.value).toBe(false);
  });

  it('switching on records the grant, then calls onGranted', async () => {
    const g = gate();
    mockGate.mockReturnValue(g);
    const onGranted = jest.fn();
    await render(<CollectionGrantNote status="missing" onGranted={onGranted} />);
    await fireEvent(collectionSwitch(), 'valueChange', true);
    expect(g.grant).toHaveBeenCalledTimes(1);
    expect(onGranted).toHaveBeenCalledTimes(1);
  });

  it('does not call onGranted when the grant failed to store', async () => {
    const g = gate({ grant: jest.fn().mockResolvedValue(false) });
    mockGate.mockReturnValue(g);
    const onGranted = jest.fn();
    await render(<CollectionGrantNote status="missing" onGranted={onGranted} />);
    await fireEvent(collectionSwitch(), 'valueChange', true);
    expect(onGranted).not.toHaveBeenCalled();
  });

  it('works without onGranted', async () => {
    const g = gate();
    mockGate.mockReturnValue(g);
    await render(<CollectionGrantNote status="missing" />);
    await fireEvent(collectionSwitch(), 'valueChange', true);
    expect(g.grant).toHaveBeenCalledTimes(1);
  });

  it('for unknown, shows the couldn’t-check note; a retry that finds a grant calls onGranted', async () => {
    const g = gate({ check: jest.fn().mockResolvedValue('granted') });
    mockGate.mockReturnValue(g);
    const onGranted = jest.fn();
    await render(<CollectionGrantNote status="unknown" onGranted={onGranted} />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.unknown)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: COLLECTION_NOTE_COPY.retry }));
    expect(g.check).toHaveBeenCalledTimes(1);
    expect(onGranted).toHaveBeenCalledTimes(1);
  });

  it('for unknown, a retry that still cannot check does not call onGranted', async () => {
    const g = gate({ check: jest.fn().mockResolvedValue('unknown') });
    mockGate.mockReturnValue(g);
    const onGranted = jest.fn();
    await render(<CollectionGrantNote status="unknown" onGranted={onGranted} />);
    await fireEvent.press(screen.getByRole('button', { name: COLLECTION_NOTE_COPY.retry }));
    expect(onGranted).not.toHaveBeenCalled();
  });
});
