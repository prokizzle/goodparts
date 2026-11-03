import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { HitTarget } from '../../../design-tokens/spacing';
import type { FSMention, FSPart } from '../../../store/journalStore';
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
// Jest resolves the iOS menu; the native pull-down is stood in for (goodparts-i4h).
jest.mock('@expo/ui/swift-ui', () => require('../../__tests__/swiftUiMenuMock').swiftUiMenuMock());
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

const LOCAL_PROVENANCE = 'The Critic · came up 4 times';
const SERVER_PROVENANCE = 'From your recent entries';
/** A card's body: the one button that holds its headline and provenance and opens the prompt. */
const bodyFor = (text: string, provenance: string) => screen.getByRole('button', { name: `${text}, ${provenance}` });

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

// F3: the headline alone was the target, so a tap on the provenance line or beside a short
// question did nothing.
it('opens the prompt from the headline and the provenance line, as one button at least HitTarget tall', async () => {
  const onOpen = jest.fn();
  await renderList({ onOpen });
  const body = bodyFor(options[1].text, LOCAL_PROVENANCE);
  expect(body.props.accessibilityHint).toBe('Opens where this question comes from');
  expect(StyleSheet.flatten(body.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
  expect(within(body).getByText(options[1].text)).toBeTruthy();
  expect(within(body).getByText(LOCAL_PROVENANCE)).toBeTruthy();

  await fireEvent.press(screen.getByText(LOCAL_PROVENANCE));
  expect(onOpen).toHaveBeenCalledWith('part:p2');
});

it('keeps Record and the menu out of the body, so a screen reader reaches each on its own', async () => {
  await renderList();
  for (const [text, provenance] of [[options[0].text, SERVER_PROVENANCE], [options[1].text, LOCAL_PROVENANCE]]) {
    const body = bodyFor(text, provenance);
    expect(within(body).queryByRole('button', { name: /^Record: / })).toBeNull();
    expect(within(body).queryByRole('button', { name: /^Options: / })).toBeNull();
  }
  expect(screen.getByRole('button', { name: `Options: ${options[0].text}` })).toBeTruthy();
});

it('shows the headline and provenance as plain text when there is nowhere to open yet', async () => {
  await renderList({ onOpen: undefined });
  expect(screen.getByText(options[0].text)).toBeTruthy();
  expect(screen.getByText(SERVER_PROVENANCE)).toBeTruthy();
  expect(screen.queryByRole('button', { name: `${options[0].text}, ${SERVER_PROVENANCE}` })).toBeNull();
  expect(screen.queryByRole('button', { name: `${options[1].text}, ${LOCAL_PROVENANCE}` })).toBeNull();
});

it('offers Stop asking this only on server prompts', async () => {
  await renderList();
  expect(screen.getAllByRole('button', { name: /^Options: / })).toHaveLength(1);
});

// Record reads "Record: <text>"; a menu named only "Options for this prompt" said nothing about
// which card it sat on, and every card's menu had the same name.
it('names each menu after its prompt, so no two controls on the list share a name', async () => {
  const servers = [
    { id: 's1', text: 'What would rest look like today?', subject: null },
    { id: 's2', text: 'Who did you feel close to this week?', subject: null },
  ];
  await renderList({ options: servers });
  expect(screen.getByRole('button', { name: `Options: ${servers[0].text}` })).toBeTruthy();
  expect(screen.getByRole('button', { name: `Options: ${servers[1].text}` })).toBeTruthy();
  const names = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel);
  expect(names).toHaveLength(6);
  expect(new Set(names).size).toBe(names.length);
});

it('retires the server prompt only after the destructive confirm', async () => {
  const onDismiss = jest.fn();
  await renderList({ onDismiss });
  await fireEvent.press(screen.getByRole('button', { name: `Options: ${options[0].text}` }));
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
  // The card folds away first (goodparts-jss), then the prompt retires.
  await waitFor(() => expect(onDismiss).toHaveBeenCalledWith('s1'));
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

// GOO-988: a quote-back card says where its quote came from once, in the provenance line, and
// offers one action, "Open entry". The generic "From your recent entries" never shows on it.
const QUOTE_LINK = { name: 'Open entry, where this quote came from' };
const quoteOption = {
  id: 'q1',
  text: 'What feels different about this now?',
  subject: { kind: 'part' as const, id: 'p1' },
  quoteBack: { quotedSnippet: 'The meeting kept me up.', sourceEntryId: 'e1' },
};

it('labels a quote-back card once and links to the entry the quote came from', async () => {
  const onOpenSource = jest.fn();
  await renderList({ options: [quoteOption], onOpenSource });
  expect(screen.getByText('“The meeting kept me up.”')).toBeTruthy();
  expect(screen.getAllByText('From an earlier entry')).toHaveLength(1);
  expect(screen.queryByText(SERVER_PROVENANCE)).toBeNull();
  expect(screen.getByRole('button', { name: `${quoteOption.text}, quote: The meeting kept me up., From an earlier entry` })).toBeTruthy();
  const link = screen.getByRole('link', QUOTE_LINK);
  expect(within(link).getByText('Open entry')).toBeTruthy();
  await fireEvent.press(link);
  expect(onOpenSource).toHaveBeenCalledWith('e1');
});

it('keeps the quote-back provenance but offers no link when the source cannot be opened', async () => {
  await renderList({ options: [quoteOption] });
  expect(screen.getAllByText('From an earlier entry')).toHaveLength(1);
  expect(screen.queryByText(SERVER_PROVENANCE)).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText('Open entry')).toBeNull();
});

it('names the person a quote-back card names, and still links to the source entry', async () => {
  const onOpenSource = jest.fn();
  const personQuote = {
    id: 'q2',
    text: 'What is alive with Rowan this week?',
    subject: { kind: 'mention' as const, id: 'm1' },
    quoteBack: { quotedSnippet: 'Rowan called again.', sourceEntryId: 'e2' },
  };
  const mentions: FSMention[] = [{ id: 'm1', name: 'Rowan', canonicalName: 'rowan', type: 'person', frequency: 2 }];
  await renderList({ options: [personQuote], mentions, onOpenSource });
  expect(screen.getByText('About Rowan')).toBeTruthy();
  expect(screen.queryByText('From an earlier entry')).toBeNull();
  expect(screen.queryByText(SERVER_PROVENANCE)).toBeNull();
  await fireEvent.press(screen.getByRole('link', QUOTE_LINK));
  expect(onOpenSource).toHaveBeenCalledWith('e2');
  expect(screen.getByText('Open entry')).toBeTruthy();
});

// The prompt a live take is answering must not be retired out from under it.
it('holds the menu back while a take is in flight', async () => {
  await renderList({ takeInFlight: true });
  const menu = screen.getByRole('button', { name: `Options: ${options[0].text}` });
  expect(menu).toBeDisabled();
  await fireEvent.press(menu);
  expect(screen.queryByLabelText('Stop asking this')).toBeNull();
});

it('keeps the menu without mic access, since retiring a prompt records nothing', async () => {
  await renderList({ recordDisabled: true });
  const menu = screen.getByRole('button', { name: `Options: ${options[0].text}` });
  expect(menu).not.toBeDisabled();
  await fireEvent.press(menu);
  expect(screen.getByLabelText('Stop asking this')).toBeTruthy();
});

it('keeps the menu beside the body of a server prompt, and Record under both', async () => {
  await renderList();
  const menu = screen.getByRole('button', { name: `Options: ${options[0].text}` });
  let row = menu.parent;
  while (row && within(row).queryByText(options[0].text) === null) row = row.parent;
  expect(row).not.toBeNull();
  // The row that holds the menu holds the body (headline and provenance) and nothing else.
  expect(within(row!).getByText(SERVER_PROVENANCE)).toBeTruthy();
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

// GOO-911: a server prompt that arrived since Home was last seen wears a "New" chip.
describe('the New chip', () => {
  it('marks only the server prompts it is given, in place, and says so first', async () => {
    await renderList({ newIds: new Set(['s1']) });
    expect(screen.getAllByText('New')).toHaveLength(1);
    expect(within(cardFor(options[0].text)).getByText('New')).toBeTruthy();
    expect(bodyFor(`New. ${options[0].text}`, SERVER_PROVENANCE)).toBeTruthy();
    expect(bodyFor(options[1].text, LOCAL_PROVENANCE)).toBeTruthy();
    const texts = textsInOrder();
    expect(texts.indexOf(options[0].text)).toBeLessThan(texts.indexOf(options[1].text));
  });

  it('marks nothing without new ids', async () => {
    await renderList();
    expect(screen.queryByText('New')).toBeNull();
  });
});
