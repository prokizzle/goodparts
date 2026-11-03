import {
  selectHomePromptOptions,
  subjectsAnsweredToday,
  promptOptionKey,
  findPromptOption,
  answersOnce,
  firstQuestionChoice,
  selectHomePrompts,
  DEFAULT_DAILY_PROMPT,
  promptOptionsSignature,
} from '../homePromptOptions';
import { EMPTY_SEED_HISTORY, starterQuestions } from '../seedRotation';
import { generatePrompts, GENERAL_PROMPTS, type GeneratedPrompt, type PromptOption } from '../promptGenerator';
import type { ReflectSubjectRef } from '../../../data/reflectSubject';
import { localDayNumber } from '../../../utils/localDay';

const server = [
  { id: 's1', type: 'gap_fill', text: 'When the meeting replays at 2am…', targetKind: 'part', targetId: 'p1' },
  { id: 's2', type: 'disambiguate', text: 'Same Sara?', targetKind: null, targetId: null },
];

describe('selectHomePromptOptions', () => {
  it('drops non-recordable types and ends with the daily prompt', () => {
    const out = selectHomePromptOptions({
      serverPrompts: server,
      generated: [{ id: 'part:p9', text: 'What is the Critic…?', source: 'part', subject: { kind: 'part', id: 'p9' } }],
      localDay: 0,
      firstSession: null,
      answeredToday: [],
    });
    expect(out.map((o) => o.id)).toEqual(['s1', null]);
    expect(out[1].subject).toEqual({ kind: 'part', id: 'p9' });
  });

  it("falls back to the general pool's first question when nothing was generated", () => {
    expect(DEFAULT_DAILY_PROMPT).toBe(GENERAL_PROMPTS[0]);
    const out = selectHomePromptOptions({ serverPrompts: [], generated: [], localDay: 3, firstSession: null, answeredToday: [] });
    expect(out).toEqual([{ id: null, text: DEFAULT_DAILY_PROMPT, subject: null }]);
  });

  // The first-session lead outranks priority (GOO-379), and the list keeps everything else in
  // its order behind it (the #548 review).
  describe('with a first-session lead', () => {
    const ranked = [
      { id: 's1', type: 'gap_fill', text: 'When the meeting replays at 2am…', targetKind: 'part', targetId: 'p1' },
      { id: 's2', type: 'disambiguate', text: 'Same Sara?', targetKind: null, targetId: null },
      { id: 's3', type: 'reflect', text: 'What stayed with you today?', targetKind: null, targetId: null },
      { id: 's4', type: 'enrich', text: 'What is Sam like when things go well?', targetKind: 'person', targetId: 'm1' },
    ];
    const select = (firstSession: PromptOption) =>
      selectHomePromptOptions({ serverPrompts: ranked, generated: [], localDay: 0, firstSession, answeredToday: [] });

    it('puts a lead about the entry first, then the server prompts in order, then the daily prompt', () => {
      const lead: PromptOption = { id: null, text: 'What more is there to “A long day”?', subject: { kind: 'entry', id: 'e1' } };

      expect(select(lead)).toEqual([
        lead,
        { id: 's1', text: ranked[0].text, subject: { kind: 'part', id: 'p1' } },
        { id: 's3', text: ranked[2].text, subject: null },
        { id: 's4', text: ranked[3].text, subject: { kind: 'mention', id: 'm1' } },
        { id: null, text: DEFAULT_DAILY_PROMPT, subject: null },
      ]);
    });

    it('moves a server prompt that leads to the front, without listing it twice', () => {
      const lead: PromptOption = { id: 's4', text: ranked[3].text, subject: { kind: 'mention', id: 'm1' } };

      expect(select(lead).map((o) => o.id)).toEqual(['s4', 's1', 's3', null]);
    });
  });
});

// GOO-1109: the starter question chosen in onboarding is the day's card until the first take.
describe('the first question chosen in onboarding', () => {
  const generated = generatePrompts([], [], { firstPart: null, focus: 'stress' });
  const select = (firstQuestionId: string | null | undefined) =>
    selectHomePromptOptions({ serverPrompts: [], generated, localDay: 5, firstSession: null, answeredToday: [], firstQuestionId });

  it('is the daily prompt in place of the day\'s own pick', () => {
    const dayPick = select(null).at(-1)!;
    const chosen = generated.find((p) => p.text !== dayPick.text)!;
    expect(select(chosen.id).at(-1)).toEqual({ id: null, text: chosen.text, subject: null });
    expect(promptOptionKey(select(chosen.id).at(-1)!)).toBe('daily');
  });

  it('leaves the day\'s pick when the chosen question is no longer in the pool', () => {
    expect(select('general:99')).toEqual(select(undefined));
    expect(select('seed:arch:withdrawer:0')).toEqual(select(undefined));
  });

  // GOO-1115: 1.0.2 and 1.0.3 saved the old ids.
  it('still opens a question chosen by its old id', () => {
    expect(select('seed:part').at(-1)?.text).toBe(generated.find((p) => p.id === 'seed:arch:someone-else:0')?.text);
    expect(select('seed:focus:1').at(-1)?.text).toBe(generated.find((p) => p.id === 'seed:focus:stress:1')?.text);
  });

  it('is offered only for a profile that chose one, and only until the first take', () => {
    expect(firstQuestionChoice({ firstQuestionId: 'general:2' }, 0)).toBe('general:2');
    expect(firstQuestionChoice({ firstQuestionId: 'general:2' }, 1)).toBeNull();
    expect(firstQuestionChoice({}, 0)).toBeNull();
    expect(firstQuestionChoice(null, 0)).toBeNull();
  });
});

// GOO-1115: before a part or person is named, the daily question opens on onboarding's first card
// and then rotates through the seed sets without repeating, from a history kept on the device.
describe('selectHomePrompts and the seed history', () => {
  const generated = generatePrompts([], [], { firstPart: 'Inner Critic', focus: 'self' });
  const input = (localDay: number) => ({ serverPrompts: [], generated, localDay, firstSession: null, answeredToday: [] });

  it("shows onboarding's first card on the first day, and records it", () => {
    const { options, seedHistory } = selectHomePrompts({ ...input(20700), seedHistory: EMPTY_SEED_HISTORY });
    const card = starterQuestions(generated, 20700)[0];
    expect(options.at(-1)?.text).toBe(card.text);
    expect(seedHistory.today).toEqual({ day: 20700, id: card.id });
  });

  it('moves on to a question not yet shown the next day', () => {
    const first = selectHomePrompts({ ...input(20700), seedHistory: EMPTY_SEED_HISTORY });
    const next = selectHomePrompts({ ...input(20701), seedHistory: first.seedHistory });
    expect(next.options.at(-1)?.text).not.toBe(first.options.at(-1)?.text);
    expect(next.seedHistory.today?.day).toBe(20701);
  });

  // Review of #GOO-1115: a pin that was never recorded let the chosen question come back on a
  // later day, and opened the day after the first take on a fresh starter card.
  it('records a chosen first question as shown and as the day’s question', () => {
    const { options, seedHistory } = selectHomePrompts({ ...input(20700), seedHistory: EMPTY_SEED_HISTORY, firstQuestionId: 'general:5' });
    expect(options.at(-1)?.text).toBe(GENERAL_PROMPTS[5]);
    expect(seedHistory).toEqual({ shown: { archetype: [], focus: [], general: ['general:5'] }, today: { day: 20700, id: 'general:5' } });
  });

  it('records a pin saved by an earlier version under its current id', () => {
    const { seedHistory } = selectHomePrompts({ ...input(20700), seedHistory: EMPTY_SEED_HISTORY, firstQuestionId: 'seed:focus:1' });
    expect(seedHistory.shown.focus).toEqual(['seed:focus:self:1']);
    expect(seedHistory.today).toEqual({ day: 20700, id: 'seed:focus:self:1' });
  });

  /** The daily question and history for each day in turn; the pin holds while `pinnedUntil` lasts. */
  const days = (from: number, count: number, pin: string, pinnedUntil: number) => {
    let seedHistory = EMPTY_SEED_HISTORY;
    return Array.from({ length: count }, (_, i) => {
      const day = from + i;
      // The first take spends the pin: on the day it lands, the slot is already that day's question.
      const firstQuestionId = day <= pinnedUntil ? pin : null;
      const out = selectHomePrompts({ ...input(day), seedHistory, firstQuestionId });
      seedHistory = out.seedHistory;
      return { day, text: out.options.at(-1)!.text, seedHistory };
    });
  };

  it('keeps a card-2 pin for the rest of the day the first take spends it, and never shows it again before its set runs out', () => {
    const [, card2] = starterQuestions(generated, 20700);
    expect(card2.id).toMatch(/^seed:focus:self:/);
    const run = days(20700, 40, card2.id, 20700);
    // The take lands on day 20700: the slot stays on the chosen question until midnight.
    expect(selectHomePrompts({ ...input(20700), seedHistory: run[0].seedHistory }).options.at(-1)?.text).toBe(card2.text);
    const focusTexts = generated.filter((p) => p.id.startsWith('seed:focus:')).map((p) => p.text);
    const laterFocus = run.slice(1).map((r) => r.text).filter((t) => focusTexts.includes(t));
    // The other seven focus questions come first.
    expect(laterFocus.length).toBeGreaterThanOrEqual(7);
    expect(laterFocus.slice(0, 7)).not.toContain(card2.text);
    expect(new Set(laterFocus.slice(0, 7)).size).toBe(7);
  });

  it('records a pin held several days once, and rotates after it rather than opening on a starter card', () => {
    const pin = 'seed:arch:inner-critic:2';
    const run = days(20700, 6, pin, 20703);
    const held = run[3].seedHistory;
    expect(held.shown.archetype).toEqual([pin]);
    expect(held.today).toEqual({ day: 20703, id: pin });
    const next = run[4];
    expect(next.seedHistory.today?.day).toBe(20704);
    // Day 20704 is a focus day in the rotation (20704 % 3 === 1), not the starter card.
    expect(next.seedHistory.today?.id).toMatch(/^seed:focus:self:/);
  });

  it('leaves the history alone once real parts replace the seed', () => {
    const withPart = generatePrompts([{ id: 'p1', name: 'the Planner' }], [], { firstPart: 'Inner Critic', focus: 'self' });
    const { seedHistory } = selectHomePrompts({ ...input(20700), generated: withPart, seedHistory: EMPTY_SEED_HISTORY });
    expect(seedHistory).toBe(EMPTY_SEED_HISTORY);
  });

  it('reads an absent history as empty', () => {
    expect(selectHomePrompts(input(20700)).options).toEqual(selectHomePrompts({ ...input(20700), seedHistory: EMPTY_SEED_HISTORY }).options);
  });
});

describe('promptOptionKey', () => {
  it('uses the server id, else the subject, else daily', () => {
    expect(promptOptionKey({ id: 's1', text: 'x', subject: null })).toBe('s1');
    expect(promptOptionKey({ id: null, text: 'x', subject: { kind: 'entry', id: 'e1' } })).toBe('entry:e1');
    expect(promptOptionKey({ id: null, text: 'x', subject: null })).toBe('daily');
  });
});

describe('answersOnce', () => {
  it('holds for a server prompt and the first-session lead about the entry', () => {
    expect(answersOnce({ id: 's1', text: 'x', subject: null })).toBe(true);
    expect(answersOnce({ id: 's1', text: 'x', subject: { kind: 'part', id: 'p1' } })).toBe(true);
    expect(answersOnce({ id: null, text: 'x', subject: { kind: 'entry', id: 'e1' } })).toBe(true);
  });

  // GOO-910: a take on the day's part or person card retires that subject for the rest of the
  // local day, so the card is answered, not offered again.
  it("holds for the day's pick about a part or a person", () => {
    expect(answersOnce({ id: null, text: 'x', subject: { kind: 'part', id: 'p1' } })).toBe(true);
    expect(answersOnce({ id: null, text: 'x', subject: { kind: 'mention', id: 'm1' } })).toBe(true);
  });

  it('does not hold for the subjectless daily slot, which home keeps offering', () => {
    expect(answersOnce({ id: null, text: 'x', subject: null })).toBe(false);
  });
});

describe('findPromptOption', () => {
  it('returns the matching option or null once it has been retired', () => {
    const opts = [{ id: 's1', text: 'x', subject: null }];
    expect(findPromptOption(opts, 's1')).toBe(opts[0]);
    expect(findPromptOption(opts, 's9')).toBeNull();
  });
});

// A local key names a slot, not a text: `daily`, or the part or person the day's pick names.
// When the pick moves, the key resolves to another text or to nothing. The prompt detail screen
// depends on this: it keeps the option it first resolved for a key instead of resolving the key
// again on every render.
describe("the day's pick is keyed by its slot, not its text", () => {
  const generalPool: GeneratedPrompt[] = [0, 1, 2, 3].map((i) => ({
    id: `general:${i}`,
    text: `general ${i}`,
    source: 'general',
    subject: null,
  }));
  const seededPool: GeneratedPrompt[] = [
    { id: 'seed:focus:0', text: 'seed 0', source: 'general', subject: null },
    ...generalPool,
  ];
  const partPool: GeneratedPrompt[] = [
    { id: 'part:p1', text: 'about p1', source: 'part', subject: { kind: 'part', id: 'p1' } },
    { id: 'part:p9', text: 'about p9', source: 'part', subject: { kind: 'part', id: 'p9' } },
  ];
  const resolve = (generated: GeneratedPrompt[], localDay: number, key: string) =>
    findPromptOption(selectHomePromptOptions({ serverPrompts: [], generated, localDay, firstSession: null, answeredToday: [] }), key);

  it('resolves daily to another text when the seed arrives or the day turns', () => {
    const days = Array.from({ length: 30 }, (_, d) => d);
    expect(days.some((d) => resolve(seededPool, d, 'daily')?.text === 'seed 0' && resolve(generalPool, d, 'daily')?.text !== 'seed 0')).toBe(true);
    expect(days.some((d) => resolve(generalPool, d, 'daily')?.text !== resolve(generalPool, d + 1, 'daily')?.text)).toBe(true);
  });

  it('stops resolving a subject key once the pick moves off it', () => {
    const options = (answeredToday: ReflectSubjectRef[]) =>
      selectHomePromptOptions({ serverPrompts: [], generated: partPool, localDay: 3, firstSession: null, answeredToday });
    const picked = options([]).at(-1)!;
    const key = promptOptionKey(picked);
    expect(picked.subject).not.toBeNull();
    expect(resolve(partPool, 3, key)).toEqual(picked);
    expect(findPromptOption(options([picked.subject!]), key)).toBeNull();
  });
});

// GOO-910. A part or person answered today, or with a take still pending, is not the day's card
// again until tomorrow. Retirement filters the pool after generatePrompts has decided on the
// onboarding seed, so an established user whose every subject is answered gets a general prompt.
describe("retiring the day's subjects", () => {
  const critic = { id: 'p1', name: 'the Critic' };
  const sara = { id: 'm1', name: 'Sara' };
  const dailyOf = (generated: GeneratedPrompt[], localDay: number, answeredToday: ReflectSubjectRef[]) =>
    selectHomePromptOptions({ serverPrompts: [], generated, localDay, firstSession: null, answeredToday }).at(-1)!;

  it('never offers a subject answered today, on any day', () => {
    const generated = generatePrompts([critic], [sara]);
    for (let day = 0; day < 60; day += 1) {
      expect(dailyOf(generated, day, [{ kind: 'part', id: 'p1' }]).subject).not.toEqual({ kind: 'part', id: 'p1' });
      expect(dailyOf(generated, day, [{ kind: 'mention', id: 'm1' }]).subject).not.toEqual({ kind: 'mention', id: 'm1' });
    }
  });

  it('gives a general prompt, never the onboarding seed, when every subject is answered', () => {
    const seed = { firstPart: 'Inner Critic', focus: 'stress' as const };
    const generated = generatePrompts([critic], [sara], seed);
    for (let day = 0; day < 60; day += 1) {
      const daily = dailyOf(generated, day, [{ kind: 'part', id: 'p1' }, { kind: 'mention', id: 'm1' }]);
      expect(daily.subject).toBeNull();
      expect(GENERAL_PROMPTS).toContain(daily.text);
    }
  });

  it('ignores answered subjects the pool does not hold, and entry or insight subjects', () => {
    const generated = generatePrompts([critic], [sara]);
    for (let day = 0; day < 20; day += 1) {
      expect(dailyOf(generated, day, [{ kind: 'part', id: 'gone' }, { kind: 'entry', id: 'p1' }, { kind: 'insight', id: 'm1' }])).toEqual(
        dailyOf(generated, day, []),
      );
    }
  });
});

describe('subjectsAnsweredToday', () => {
  const noon = new Date(2026, 9, 1, 12).getTime();
  const today = localDayNumber(noon);
  const at = (ms: number) => new Date(ms);
  const teddy: ReflectSubjectRef = { kind: 'mention', id: 'a5d3eac2' };
  const critic: ReflectSubjectRef = { kind: 'part', id: 'p1' };

  it("collects today's entry subjects and every pending take's subject", () => {
    const answered = subjectsAnsweredToday({
      entries: [
        { createdAt: at(noon), subject: teddy },
        { createdAt: at(new Date(2026, 9, 1, 0, 0, 1).getTime()), subject: critic },
        { createdAt: at(noon) },
      ],
      pendingTakes: [{ subject: { kind: 'mention', id: '8349f6f7' } }, { subject: null }, {}],
      localDay: today,
    });
    expect(answered).toEqual([teddy, critic, { kind: 'mention', id: '8349f6f7' }]);
  });

  it('lets a subject answered yesterday, or at an unknown time, be offered again', () => {
    expect(
      subjectsAnsweredToday({
        entries: [
          { createdAt: at(new Date(2026, 8, 30, 23, 59, 59).getTime()), subject: teddy },
          { subject: critic },
        ],
        pendingTakes: [],
        localDay: today,
      }),
    ).toEqual([]);
  });
});

// The replay from GOO-910. Prod, local day 2026-10-01 (day 20727): 15 parts, 19 mentions and the
// 4 general prompts. Cora leads at 19; Marisol and Teddy tie at 5 and come back in either order, Marisol
// first at the start. The person records on the Teddy card, Teddy goes to 6 and above Marisol; then on
// the Marisol card, Marisol goes to 6 and the tie with Teddy comes back either way round. Before the fix
// the card read Teddy, Marisol, Teddy. The fixture ids are chosen so the day's card starts on Teddy and
// moves to Marisol, as it did on the device; the real ids are not in the test.
describe('GOO-910 replay: Teddy, then Marisol, on one day', () => {
  const LOCAL_DAY = 20727;
  const TEDDY = { id: '6a99b44c', name: 'Teddy' };
  const MARISOL = { id: '0006fc96', name: 'Marisol' };
  const CORA = { id: 'b0a0c0a0', name: 'Cora' };
  const parts = Array.from({ length: 15 }, (_, i) => ({ id: `part-${i}`, name: `Part ${i}` }));
  const rest = Array.from({ length: 16 }, (_, i) => ({ id: `person-${i}`, name: `Person ${i}` }));
  const teddyRef: ReflectSubjectRef = { kind: 'mention', id: TEDDY.id };
  const marisolRef: ReflectSubjectRef = { kind: 'mention', id: MARISOL.id };

  /** The pool loadMentions hands back, sorted by frequency, with the ties in the given order. */
  const pool = (top3: { id: string; name: string }[]) => generatePrompts(parts, [...top3, ...rest]);
  const daily = (top3: { id: string; name: string }[], answeredToday: ReflectSubjectRef[]) =>
    selectHomePromptOptions({ serverPrompts: [], generated: pool(top3), localDay: LOCAL_DAY, firstSession: null, answeredToday }).at(-1)!;

  it('moves from Teddy to Marisol and never offers Teddy again once his take is pending or saved', () => {
    // Before the takes: Cora 19, Marisol 5, Teddy 5. The card is Teddy's, whichever way the tie comes.
    const start = daily([CORA, MARISOL, TEDDY], []);
    expect(start.subject).toEqual(teddyRef);
    expect(start.text).toContain('Teddy');
    expect(daily([CORA, TEDDY, MARISOL], [])).toEqual(start);

    // The take stops: pending, Teddy still at 5 and below Marisol. Then it is saved: Teddy at 6, above Marisol.
    const teddyPending = daily([CORA, MARISOL, TEDDY], [start.subject!]);
    const teddySaved = daily([CORA, TEDDY, MARISOL], [start.subject!]);
    expect(teddyPending.subject).toEqual(marisolRef);
    expect(teddySaved).toEqual(teddyPending);

    // Recording on the Marisol card: Marisol at 6 too, and the tie comes back either way round.
    for (const order of [[CORA, MARISOL, TEDDY], [CORA, TEDDY, MARISOL]]) {
      const after = daily(order, [teddyRef, teddySaved.subject!]);
      expect(after.subject).not.toEqual(teddyRef);
      expect(after.subject).not.toEqual(marisolRef);
      expect(after.text).not.toContain('Teddy');
      expect(after.text).not.toContain('Marisol');
    }
    expect(daily([CORA, MARISOL, TEDDY], [teddyRef, marisolRef])).toEqual(daily([CORA, TEDDY, MARISOL], [teddyRef, marisolRef]));
  });

  it('never re-offers a person answered earlier that day, take after take, as the list reorders', () => {
    let mentions = [CORA, MARISOL, TEDDY, ...rest];
    const answered: ReflectSubjectRef[] = [];
    for (let take = 0; take < 12; take += 1) {
      const card = selectHomePromptOptions({
        serverPrompts: [],
        generated: generatePrompts(parts, mentions),
        localDay: LOCAL_DAY,
        firstSession: null,
        answeredToday: answered,
      }).at(-1)!;
      for (const done of answered) expect(card.subject).not.toEqual(done);
      // The same card whatever the order of the list.
      expect(
        selectHomePromptOptions({
          serverPrompts: [],
          generated: generatePrompts([...parts].reverse(), [...mentions].reverse()),
          localDay: LOCAL_DAY,
          firstSession: null,
          answeredToday: answered,
        }).at(-1),
      ).toEqual(card);
      if (!card.subject) break;
      answered.push(card.subject);
      // The take raises the subject's frequency, which moves it to the top of its list.
      if (card.subject.kind === 'mention') {
        const id = card.subject.id;
        mentions = [...mentions.filter((m) => m.id === id), ...mentions.filter((m) => m.id !== id)];
      }
    }
    expect(answered.length).toBeGreaterThan(1);
  });
});

describe('promptOptionsSignature', () => {
  const base: PromptOption = { id: 's1', text: 'What does the Critic guard?', subject: { kind: 'part', id: 'p1' }, quoteBack: { quotedSnippet: 'the ferry', sourceEntryId: 'e1' } };

  it('is the same for options rebuilt with the same content', () => {
    expect(promptOptionsSignature([{ ...base }, { id: null, text: 'Daily', subject: null }]))
      .toBe(promptOptionsSignature([{ ...base }, { id: null, text: 'Daily', subject: null }]));
  });

  it('changes with a field it does not name, so a field PromptOption gains later is covered', () => {
    const extended = { ...base, tone: 'gentle' } as PromptOption;
    expect(promptOptionsSignature([extended])).not.toBe(promptOptionsSignature([base]));
  });

  it('changes with any field, or the order', () => {
    const variants: PromptOption[] = [
      { ...base, id: 's2' },
      { ...base, text: 'What does the Planner guard?' },
      { ...base, subject: { kind: 'mention', id: 'p1' } },
      { ...base, subject: { kind: 'part', id: 'p2' } },
      { ...base, subject: null },
      { ...base, quoteBack: { quotedSnippet: 'the train', sourceEntryId: 'e1' } },
      { ...base, quoteBack: { quotedSnippet: 'the ferry', sourceEntryId: 'e2' } },
      { ...base, quoteBack: undefined },
    ];
    const signatures = new Set([base, ...variants].map((o) => promptOptionsSignature([o])));
    expect(signatures.size).toBe(variants.length + 1);
    const daily: PromptOption = { id: null, text: 'Daily', subject: null };
    expect(promptOptionsSignature([base, daily])).not.toBe(promptOptionsSignature([daily, base]));
  });
});
