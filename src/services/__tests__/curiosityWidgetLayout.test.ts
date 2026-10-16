import { curiosityWidgetProps, curiosityWidgetSnapshot, type CuriosityWidgetProps } from '../curiosityWidgetPolicy';

jest.mock('expo-widgets', () => ({
  createWidget: jest.fn((name: string, layout: unknown) => ({ name, layout, updateTimeline: jest.fn() })),
}));

/**
 * GOO-1118: the 'widget' directive compiles the layout to source text, which the extension
 * evaluates with only @expo/ui's views, modifiers and the JSX runtime in scope. These tests run
 * that same text against stand-ins for those globals, so a branch that reached for anything else
 * in this module throws a ReferenceError here instead of drawing a red box on a phone.
 */
interface Node { type: string; props: Record<string, unknown> & { modifiers?: Modifier[]; children?: unknown } }
interface Modifier { modifier: string; args: unknown[] }

const VIEWS = ['Circle', 'HStack', 'Image', 'Link', 'Spacer', 'Text', 'VStack', 'ZStack'];
const MODIFIERS = [
  'accessibilityLabel', 'containerBackground', 'font', 'foregroundStyle', 'frame', 'kerning', 'lineLimit',
  'minimumScaleFactor', 'widgetAccentedRenderingMode', 'widgetURL',
];

function layoutFunction(): (props: CuriosityWidgetProps, environment: Record<string, unknown>) => Node {
  const { curiosityQuestionWidget } = jest.requireActual('../curiosityWidgetNative') as { curiosityQuestionWidget: { layout: unknown } };
  const source = curiosityQuestionWidget.layout;
  expect(typeof source).toBe('string');
  const views = VIEWS.map((name) => Object.assign(() => undefined, { widgetView: name }));
  const modifiers = MODIFIERS.map((name) => (...args: unknown[]): Modifier => ({ modifier: name, args }));
  const jsx = (type: { widgetView: string }, props: Node['props']): Node => ({ type: type.widgetView, props });
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const build = new Function(...VIEWS, ...MODIFIERS, '_jsx', '_jsxs', `return (${source as string});`);
  return build(...views, ...modifiers, jsx, jsx);
}

const render = (props: CuriosityWidgetProps, environment: Record<string, unknown> = {}) =>
  layoutFunction()(props, { widgetFamily: 'systemSmall', colorScheme: 'light', widgetRenderingMode: 'fullColor', showsContainerBackground: true, ...environment });

function children(node: Node): Node[] {
  const raw = node.props.children;
  const list = Array.isArray(raw) ? raw.flat(Infinity) : [raw];
  return list.filter((child): child is Node => Boolean(child) && typeof child === 'object' && 'type' in (child as object));
}
function all(node: Node): Node[] {
  return [node, ...children(node).flatMap(all)];
}
const ofType = (node: Node, type: string) => all(node).filter((child) => child.type === type);
const texts = (node: Node) => ofType(node, 'Text').map((text) => String(text.props.children));
const modifier = (node: Node, name: string) => node.props.modifiers?.find((entry) => entry.modifier === name);
const images = (node: Node) => ofType(node, 'Image').map((image) => image.props.systemName);

const QUESTION = curiosityWidgetProps(curiosityWidgetSnapshot({
  enabled: true, appLockEnabled: false, prompt: { key: 'daily', text: 'What does a quiet hour give you?' },
}));
const OFF = curiosityWidgetProps(curiosityWidgetSnapshot({ enabled: false, appLockEnabled: false, prompt: null }));
const WAITING = curiosityWidgetProps(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt: null }));
const LOCKED = curiosityWidgetProps(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: true, prompt: null }));

describe.each(['systemSmall', 'systemMedium'])('curiosity widget layout, %s', (widgetFamily) => {
  it.each([['light', '#f4f1ec'], ['dark', '#1a1e18']])('paints the %s canvas from the app tokens', (colorScheme, canvas) => {
    for (const props of [QUESTION, OFF, WAITING, LOCKED]) {
      expect(modifier(render(props, { widgetFamily, colorScheme }), 'containerBackground')?.args).toEqual([canvas, 'widget']);
    }
  });

  it('labels every state with the eyebrow', () => {
    for (const props of [QUESTION, OFF, WAITING, LOCKED]) {
      expect(texts(render(props, { widgetFamily }))[0]).toBe('TODAY\'S QUESTION');
    }
  });

  it('sets the question in the serif face', () => {
    const question = ofType(render(QUESTION, { widgetFamily }), 'Text').find((text) => text.props.children === QUESTION.message)!;
    expect(modifier(question, 'font')?.args[0]).toMatchObject({ design: 'serif' });
  });

  it('opens the widget setting from the turned-off state, with no prompt anywhere in it', () => {
    const tree = render(OFF, { widgetFamily });
    expect(modifier(tree, 'widgetURL')?.args).toEqual(['goodparts:///settings/curiosity-widget']);
    expect(texts(tree)).toEqual(['TODAY\'S QUESTION', 'A gentle question, ready when you are.', 'Turn it on in Settings']);
    expect(images(tree)).toEqual(['chevron.right']);
    expect(ofType(tree, 'Link')).toEqual([]);
  });

  it('opens the app from the waiting state, with no target of its own', () => {
    const tree = render(WAITING, { widgetFamily });
    expect(modifier(tree, 'widgetURL')).toBeUndefined();
    expect(texts(tree)).toEqual(['TODAY\'S QUESTION', 'Your next question is waiting.', 'Open GoodParts']);
    expect(images(tree)).toEqual([]);
  });

  it('shows only the lock and the count under app lock, with no target', () => {
    const tree = render(LOCKED, { widgetFamily });
    expect(modifier(tree, 'widgetURL')).toBeUndefined();
    expect(texts(tree)).toEqual(['TODAY\'S QUESTION', '1 question waiting']);
    expect(images(tree)).toEqual(['lock.fill']);
    expect(ofType(tree, 'Link')).toEqual([]);
  });

  it('keeps the whole widget a recording target for the question', () => {
    expect(modifier(render(QUESTION, { widgetFamily }), 'widgetURL')?.args).toEqual(['goodparts:///prompt/daily?record=1']);
  });

  it('paints one hierarchical tone on tinted and StandBy-at-night screens', () => {
    for (const widgetRenderingMode of ['accented', 'vibrant']) {
      const styles = all(render(QUESTION, { widgetFamily, widgetRenderingMode }))
        .map((node) => modifier(node, 'foregroundStyle')?.args[0])
        .filter((style) => style !== undefined);
      expect(styles.length).toBeGreaterThan(0);
      expect(styles.every((style) => typeof style === 'object')).toBe(true);
      expect(ofType(render(QUESTION, { widgetFamily, widgetRenderingMode }), 'Circle')).toEqual([]);
    }
  });

  it('accents the mic glyph on tinted screens', () => {
    const mic = ofType(render(QUESTION, { widgetFamily, widgetRenderingMode: 'accented' }), 'Image')
      .find((image) => image.props.systemName === 'mic.fill')!;
    expect(modifier(mic, 'widgetAccentedRenderingMode')?.args).toEqual(['accented']);
  });

  // An entry written by the bundle before GOO-1118 carries only kind, message and targetUrl.
  it('draws a question from an older bundle as a recording target', () => {
    const tree = render({ kind: 'prompt', message: 'An older question', targetUrl: 'goodparts:///prompt/old?record=1' }, { widgetFamily });
    expect(texts(tree)).toContain('An older question');
    expect(modifier(tree, 'widgetURL')?.args).toEqual(['goodparts:///prompt/old?record=1']);
    expect(ofType(tree, 'Link').map((link) => link.props.destination)).not.toContain('goodparts:///prompt/old');
  });

  it('draws a placeholder from an older bundle as a plain line with no target', () => {
    const tree = render({ kind: 'placeholder', message: 'Open GoodParts to see your question.' }, { widgetFamily });
    expect(texts(tree)).toEqual(['TODAY\'S QUESTION', 'Open GoodParts to see your question.']);
    expect(modifier(tree, 'widgetURL')).toBeUndefined();
  });
});

describe('curiosity widget layout, size-specific question', () => {
  it('fits the small question in four lines, with the mic glyph and no links', () => {
    const tree = render(QUESTION);
    const question = ofType(tree, 'Text').find((text) => text.props.children === QUESTION.message)!;
    expect(modifier(question, 'lineLimit')?.args).toEqual([4]);
    expect(modifier(question, 'font')?.args[0]).toMatchObject({ size: 17 });
    expect(images(tree)).toEqual(['mic.fill']);
    expect(ofType(tree, 'Link')).toEqual([]);
  });

  it('enlarges the small question when StandBy draws no background', () => {
    const question = ofType(render(QUESTION, { showsContainerBackground: false }), 'Text')
      .find((text) => text.props.children === QUESTION.message)!;
    expect(modifier(question, 'font')?.args[0]).toMatchObject({ size: 20 });
  });

  it('gives medium two targets: the question opens it to read, the mic opens it recording', () => {
    const tree = render(QUESTION, { widgetFamily: 'systemMedium' });
    const [read, record] = ofType(tree, 'Link');
    expect(read.props.destination).toBe('goodparts:///prompt/daily?from=widget');
    expect(texts(read)).toContain(QUESTION.message);
    expect(record.props.destination).toBe('goodparts:///prompt/daily?record=1');
    expect(modifier(record, 'accessibilityLabel')?.args).toEqual([`Record: ${QUESTION.message}`]);
    expect(ofType(record, 'Circle')).toHaveLength(1);
  });

  it('fits the medium question in three lines at the larger size', () => {
    const question = ofType(render(QUESTION, { widgetFamily: 'systemMedium' }), 'Text')
      .find((text) => text.props.children === QUESTION.message)!;
    expect(modifier(question, 'lineLimit')?.args).toEqual([3]);
    expect(modifier(question, 'font')?.args[0]).toMatchObject({ size: 20 });
  });

  it('drops the filled circle when StandBy draws no background', () => {
    expect(ofType(render(QUESTION, { widgetFamily: 'systemMedium', showsContainerBackground: false }), 'Circle')).toEqual([]);
  });

  it('uses the dark mic and glyph colours on a dark Home Screen', () => {
    const tree = render(QUESTION, { widgetFamily: 'systemMedium', colorScheme: 'dark' });
    expect(modifier(ofType(tree, 'Circle')[0], 'foregroundStyle')?.args).toEqual(['#a8b5a0']);
    const glyph = ofType(tree, 'Image').find((image) => image.props.systemName === 'mic.fill')!;
    expect(modifier(glyph, 'foregroundStyle')?.args).toEqual(['#1a1e18']);
  });
});
