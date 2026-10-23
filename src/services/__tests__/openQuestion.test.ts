import { currentOpenQuestion, openQuestionFor, setOpenQuestion, subscribeOpenQuestion } from '../openQuestion';

it('holds the question home shows until it changes or clears', () => {
  expect(currentOpenQuestion()).toBeNull();
  setOpenQuestion('What needs your attention?');
  expect(currentOpenQuestion()).toBe('What needs your attention?');
  setOpenQuestion(null);
  expect(currentOpenQuestion()).toBeNull();
});

describe('openQuestionFor', () => {
  const option = (subject: { kind: 'part' | 'mention' | 'insight' | 'entry'; id: string } | null) => ({
    id: 's1',
    text: 'A question',
    subject,
  });

  it('is the text of a prompt about a part', () => {
    expect(openQuestionFor(option({ kind: 'part', id: 'p1' }))).toBe('A question');
  });

  it('is null for a prompt about a person, whose name the reveal must never show', () => {
    expect(openQuestionFor(option({ kind: 'mention', id: 'm1' }))).toBeNull();
  });

  it('is null for a prompt with no part subject, which nothing marks free of a name', () => {
    expect(openQuestionFor(option(null))).toBeNull();
    expect(openQuestionFor(option({ kind: 'entry', id: 'e1' }))).toBeNull();
    expect(openQuestionFor(undefined)).toBeNull();
  });
});

describe('subscribeOpenQuestion', () => {
  afterEach(() => setOpenQuestion(null));

  it('tells each listener when the question changes, until it unsubscribes', () => {
    const first = jest.fn();
    const second = jest.fn();
    const stopFirst = subscribeOpenQuestion(first);
    const stopSecond = subscribeOpenQuestion(second);

    setOpenQuestion('What is the Planner protecting you from?');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    stopFirst();
    setOpenQuestion(null);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    stopSecond();
  });

  it('stays quiet when the same value is set again', () => {
    const listener = jest.fn();
    const stop = subscribeOpenQuestion(listener);
    setOpenQuestion('Same question');
    setOpenQuestion('Same question');
    expect(listener).toHaveBeenCalledTimes(1);
    setOpenQuestion(null);
    setOpenQuestion(null);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it('lets a listener unsubscribe while being told, without skipping the others', () => {
    const later = jest.fn();
    let stopSelf = () => {};
    stopSelf = subscribeOpenQuestion(() => stopSelf());
    const stopLater = subscribeOpenQuestion(later);
    setOpenQuestion('A question');
    expect(later).toHaveBeenCalledTimes(1);
    stopLater();
  });
});
