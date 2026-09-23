import { Text } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { FSPart } from '../../../store/journalStore';
import { confirmDestructive } from '../../primitives/confirmDestructive';
import { PromptCardList } from '../promptCards/PromptCardList';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    accentDeep: '#a97b52', accentText: '#7a5230', hairline: '#eee', surfaceCard: '#fff', surfacePressed: '#ddd',
    textPrimary: '#222', textSecondary: '#555', textMuted: '#999', textOnPrimary: '#fff',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../primitives/confirmDestructive', () => ({ confirmDestructive: jest.fn() }));
// The real ContentMenu renders here, so its trigger label is the one the app ships.
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const options = [
  { id: 's1', text: 'When the meeting replays at 2am, what does that voice say?', subject: { kind: 'part' as const, id: 'p1' } },
  { id: null, text: 'What is the Critic trying to protect you from?', subject: { kind: 'part' as const, id: 'p2' } },
];
// Typed as the store's rows with no cast, so `npm run typecheck` checks the prop against
// what journal.tsx actually passes.
const parts: FSPart[] = [
  { id: 'p1', name: 'the Worrier', canonicalName: 'the worrier', roleCategory: 'manager', frequency: 3 },
  { id: 'p2', name: 'the Critic', canonicalName: 'the critic', roleCategory: 'manager', frequency: 4 },
];

type ListProps = Parameters<typeof PromptCardList>[0];
const renderList = (over: Partial<ListProps> = {}) =>
  render(
    <PromptCardList
      options={options}
      parts={parts}
      mentions={[]}
      recordDisabled={false}
      takeInFlight={false}
      onRecord={jest.fn()}
      onOpen={jest.fn()}
      onDismiss={jest.fn()}
      {...over}
    />,
  );

beforeEach(() => jest.clearAllMocks());

/** Every rendered text, top to bottom. */
const textsInOrder = () => screen.queryAllByText(/\S/).map((node) => String(node.props.children));

/** The card holding a prompt: the nearest ancestor of its Record button that also shows its text. */
function cardFor(text: string) {
  let node = screen.getByRole('button', { name: `Record: ${text}` });
  while (within(node).queryByText(text) === null) {
    if (!node.parent) throw new Error(`No card holds "${text}"`);
    node = node.parent;
  }
  return node;
}

it('renders one card per prompt with provenance, and never names an unnamed part', async () => {
  await renderList();
  expect(screen.getByText(options[0].text)).toBeTruthy();
  expect(screen.getByText(options[1].text)).toBeTruthy();
  expect(screen.getByText('From your recent entries')).toBeTruthy();
  expect(screen.getByText('The Critic · came up 4 times')).toBeTruthy();
  expect(screen.queryByText(/Worrier/)).toBeNull();
});

it('records against the tapped card and opens detail by key', async () => {
  const onRecord = jest.fn();
  const onOpen = jest.fn();
  await renderList({ onRecord, onOpen });
  await fireEvent.press(screen.getAllByRole('button', { name: /Record/ })[1]);
  expect(onRecord).toHaveBeenCalledWith(options[1]);
  await fireEvent.press(screen.getByText(options[0].text));
  expect(onOpen).toHaveBeenCalledWith('s1');
});

it('names each Record button after its prompt', async () => {
  await renderList();
  expect(screen.getByRole('button', { name: `Record: ${options[0].text}` })).toBeTruthy();
  expect(screen.getByRole('button', { name: `Record: ${options[1].text}` })).toBeTruthy();
});

it('announces the headline as a button that opens the prompt, when it can open', async () => {
  await renderList();
  const headline = screen.getByRole('button', { name: options[0].text });
  expect(headline.props.accessibilityHint).toBe('Opens where this question comes from');
});

it('shows the headline as plain text when there is nowhere to open yet', async () => {
  await renderList({ onOpen: undefined });
  expect(screen.getByText(options[0].text)).toBeTruthy();
  expect(screen.queryByRole('button', { name: options[0].text })).toBeNull();
  expect(screen.queryByRole('button', { name: options[1].text })).toBeNull();
});

it('offers Stop asking this only on server prompts', async () => {
  await renderList();
  // ContentMenu's own trigger label for an actions-only menu.
  expect(screen.getAllByLabelText('Options for this prompt')).toHaveLength(1);
});

it('retires the server prompt only after the destructive confirm', async () => {
  const onDismiss = jest.fn();
  await renderList({ onDismiss });
  await fireEvent.press(screen.getByLabelText('Options for this prompt'));
  await fireEvent.press(screen.getByLabelText('Stop asking this'));

  const mockConfirm = confirmDestructive as jest.Mock;
  expect(mockConfirm).toHaveBeenCalledTimes(1);
  const confirm = mockConfirm.mock.calls[0][0];
  expect(confirm).toMatchObject({
    title: 'Stop asking this?',
    message: "This question won't be suggested again.",
    confirmLabel: 'Stop asking',
  });
  expect(onDismiss).not.toHaveBeenCalled();

  await act(async () => confirm.onConfirm());
  expect(onDismiss).toHaveBeenCalledWith('s1');
});

it.each([
  ['without mic access', { recordDisabled: true }],
  ['while a take is in flight', { takeInFlight: true }],
])('disables every Record button %s', async (_label, over) => {
  const onRecord = jest.fn();
  await renderList({ ...over, onRecord });
  const buttons = screen.getAllByRole('button', { name: /^Record: / });
  expect(buttons).toHaveLength(2);
  for (const button of buttons) {
    expect(button).toBeDisabled();
    await fireEvent.press(button);
  }
  expect(onRecord).not.toHaveBeenCalled();
});

it('renders nothing for an empty list', async () => {
  await renderList({ options: [] });
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});

// Spec, "Prompt card": the prompt text as the headline, a provenance line under it.
it('puts the headline first, then where it comes from, then Record', async () => {
  await renderList();
  const texts = textsInOrder();
  const headline = texts.indexOf(options[0].text);
  const provenance = texts.indexOf('From your recent entries');
  expect(headline).toBeGreaterThanOrEqual(0);
  expect(headline).toBeLessThan(provenance);
  expect(provenance).toBeLessThan(texts.indexOf('Record'));
});

it('keeps the menu on the headline row of a server prompt, not above it', async () => {
  await renderList();
  const menu = screen.getByLabelText('Options for this prompt');
  let row = menu.parent;
  while (row && within(row).queryByText(options[0].text) === null) row = row.parent;
  expect(row).not.toBeNull();
  // The row that holds the menu and the headline holds nothing else: no provenance, no Record.
  expect(within(row!).queryByText('From your recent entries')).toBeNull();
  expect(within(row!).queryByRole('button', { name: /^Record: / })).toBeNull();
});

it('shows the record status inside the card it names, under its Record, and nowhere else', async () => {
  const status = 'Voice model is preparing';
  await renderList({ recordStatus: { key: 'part:p2', node: <Text>{status}</Text> } });

  expect(screen.getAllByText(status)).toHaveLength(1);
  expect(within(cardFor(options[1].text)).getByText(status)).toBeTruthy();
  expect(within(cardFor(options[0].text)).queryByText(status)).toBeNull();
  const texts = textsInOrder();
  expect(texts.indexOf(status)).toBeGreaterThan(texts.lastIndexOf('Record'));
});

it('shows no record status when no card holds its key', async () => {
  await renderList({ recordStatus: { key: 'retired', node: <Text>Voice model is preparing</Text> } });
  expect(screen.queryByText('Voice model is preparing')).toBeNull();
});
