import {
  FIRST_SESSION_EXCERPT_CHARS,
  firstSessionPrompt,
  type FirstSessionPromptInput,
} from '../firstSessionPrompt';

const ENTRY = {
  id: 'e1',
  status: 'enriched',
  title: 'A restless evening',
  transcript: 'I kept checking my phone all evening.',
};

/** One enriched entry, one detected part, and a prompt naming it — the whole feature. */
const input = (over: Partial<FirstSessionPromptInput> = {}): FirstSessionPromptInput => ({
  entries: [ENTRY],
  liveStatuses: {},
  parts: [{ id: 'p1' }],
  mentions: [],
  prompts: [{ id: 'pr1', text: 'What is the Caretaker protecting you from?', targetKind: 'part', targetId: 'p1' }],
  ...over,
});

describe('firstSessionPrompt — when it fires', () => {
  it('leads with the prompt naming a part found in the first entry, and records against it', () => {
    expect(firstSessionPrompt(input())).toEqual({
      id: 'pr1',
      text: 'What is the Caretaker protecting you from?',
      subject: { kind: 'part', id: 'p1' },
    });
  });

  it('resolves a person target against the mentions catalogue', () => {
    expect(
      firstSessionPrompt(
        input({
          parts: [],
          mentions: [{ id: 'm1' }],
          prompts: [{ id: 'pr9', text: 'What is alive with Dana?', targetKind: 'person', targetId: 'm1' }],
        }),
      ),
    ).toEqual({ id: 'pr9', text: 'What is alive with Dana?', subject: { kind: 'mention', id: 'm1' } });
  });

  it('keeps the server’s priority order — the first resolvable target wins', () => {
    const out = firstSessionPrompt(
      input({
        parts: [{ id: 'p1' }, { id: 'p2' }],
        prompts: [
          { id: 'pr0', text: 'Untargeted', targetKind: null, targetId: null },
          { id: 'pr1', text: 'Higher', targetKind: 'part', targetId: 'p2' },
          { id: 'pr2', text: 'Lower', targetKind: 'part', targetId: 'p1' },
        ],
      }),
    );
    expect(out?.id).toBe('pr1');
  });

  it('follows the live pipeline status, which leads the entry’s own stale one', () => {
    // Entry rows only refresh on a full reload; the enrichment is seen live first, and
    // waiting for the reload would delay the one moment this exists for.
    const out = firstSessionPrompt(
      input({
        entries: [{ ...ENTRY, status: 'synthesizing' }],
        liveStatuses: { e1: { status: 'enriched' } },
      }),
    );
    expect(out?.id).toBe('pr1');
  });
});

describe('firstSessionPrompt — degrading to nothing', () => {
  it('is null before the user has recorded anything', () => {
    expect(firstSessionPrompt(input({ entries: [], parts: [], prompts: [] }))).toBeNull();
  });

  it('is null once a second entry exists — the hook retires itself with no flag to burn', () => {
    // This is the whole "first session" test. Nothing is persisted and nothing is read
    // back, so it cannot race ForegroundHandoff's first-completion flag in either
    // direction, and it is unchanged by a relaunch.
    expect(firstSessionPrompt(input({ entries: [ENTRY, { ...ENTRY, id: 'e2' }] }))).toBeNull();
  });

  it('is null while the first entry is still in the pipeline', () => {
    expect(firstSessionPrompt(input({ entries: [{ ...ENTRY, status: 'analyzing' }] }))).toBeNull();
  });

  it('is null for an entry whose status is not known at all', () => {
    expect(firstSessionPrompt(input({ entries: [{ id: 'e1' }] }))).toBeNull();
  });

  it('is null when a live status row carries no status of its own', () => {
    const out = firstSessionPrompt(
      input({ entries: [{ ...ENTRY, status: 'analyzing' }], liveStatuses: { e1: {} } }),
    );
    expect(out).toBeNull();
  });

  it('is null while parts exist but the prompt naming one has not arrived yet', () => {
    // suggest-prompts runs AFTER the entry flips to enriched, so this window is normal and
    // can last minutes. The list keeps showing exactly what it showed before — no
    // placeholder standing in for a prompt that is on its way.
    expect(firstSessionPrompt(input({ prompts: [] }))).toBeNull();
  });

  it('is null while a mention exists but no prompt names it yet', () => {
    expect(firstSessionPrompt(input({ parts: [], mentions: [{ id: 'm1' }], prompts: [] }))).toBeNull();
  });

  it('ignores a prompt whose target no longer exists (merged or renamed away)', () => {
    // Leading with a question about a part that is gone would look like someone else's data.
    expect(
      firstSessionPrompt(
        input({ prompts: [{ id: 'pr1', text: 'Gone', targetKind: 'part', targetId: 'p-deleted' }] }),
      ),
    ).toBeNull();
  });

  it('does not resolve a person target against a part with the same id', () => {
    expect(
      firstSessionPrompt(
        input({ prompts: [{ id: 'pr1', text: 'Wrong table', targetKind: 'person', targetId: 'p1' }] }),
      ),
    ).toBeNull();
  });

  it('does not resolve a part target against a mention with the same id', () => {
    expect(
      firstSessionPrompt(
        input({
          parts: [],
          mentions: [{ id: 'm1' }],
          prompts: [{ id: 'pr1', text: 'Wrong table', targetKind: 'part', targetId: 'm1' }],
        }),
      ),
    ).toBeNull();
  });
});

describe('firstSessionPrompt — the fallback when nothing was detected', () => {
  const nothingDetected = (over: Partial<FirstSessionPromptInput> = {}) =>
    firstSessionPrompt(input({ parts: [], mentions: [], prompts: [], ...over }));

  it('grounds the prompt in the entry’s own title and records against that entry', () => {
    expect(nothingDetected()).toEqual({
      id: null,
      text: 'What more is there to “A restless evening”?',
      subject: { kind: 'entry', id: 'e1' },
    });
  });

  it('quotes the user’s own words when the entry has no title', () => {
    // The quoted sentence loses its full stop so the line does not end `evening.”?`.
    expect(nothingDetected({ entries: [{ ...ENTRY, title: undefined }] })?.text).toBe(
      'What else was going on when you said “I kept checking my phone all evening”?',
    );
  });

  it('treats a blank title as no title rather than quoting an empty phrase', () => {
    expect(nothingDetected({ entries: [{ ...ENTRY, title: '   ' }] })?.text).toContain('you said');
  });

  it('still fires when untargeted prompts exist — they are grounded in nothing', () => {
    // The generic daily prompt is explicitly NOT good enough here: on the one occasion the
    // app most needs to sound like it listened, a question about nothing reads as a
    // question about nothing.
    const out = nothingDetected({ prompts: [{ id: 'pr0', text: 'Generic', targetKind: null, targetId: null }] });
    expect(out?.subject).toEqual({ kind: 'entry', id: 'e1' });
  });

  it('cuts a long quotation at a word boundary and marks the cut', () => {
    // 'wondering ' is 10 chars, so the 60-char cut lands on the space after the sixth.
    const long = `${'wondering '.repeat(20)}about it`;
    const text = nothingDetected({ entries: [{ id: 'e1', status: 'enriched', transcript: long }] })?.text ?? '';
    const quoted = text.slice(text.indexOf('“') + 1, text.indexOf('”'));
    // Whole words only, and no space stranded before the ellipsis.
    expect(quoted).toBe(`${'wondering '.repeat(6).trimEnd()}…`);
    expect(quoted.length).toBeLessThanOrEqual(FIRST_SESSION_EXCERPT_CHARS + 1);
  });

  it('truncates a single unbroken run that has no word boundary to cut at', () => {
    const run = 'a'.repeat(FIRST_SESSION_EXCERPT_CHARS + 20);
    const text = nothingDetected({ entries: [{ id: 'e1', status: 'enriched', transcript: run }] })?.text ?? '';
    expect(text).toContain(`“${'a'.repeat(FIRST_SESSION_EXCERPT_CHARS)}…”`);
  });

  it('leaves a quotation at the limit untruncated', () => {
    const exact = 'a'.repeat(FIRST_SESSION_EXCERPT_CHARS);
    const text = nothingDetected({ entries: [{ id: 'e1', status: 'enriched', title: exact }] })?.text ?? '';
    expect(text).toContain(`“${exact}”`);
  });

  it('never lands two marks of punctuation together, whatever the entry ends with', () => {
    for (const transcript of ['I was tired.', 'Was I tired?', 'So tired!', 'I was tired…', 'tired,']) {
      const text = nothingDetected({ entries: [{ id: 'e1', status: 'enriched', transcript }] })?.text ?? '';
      expect(text).toMatch(/”\?$/u);
      expect(text).not.toMatch(/[.,;:!?…]”/u);
    }
  });

  it('is null when there is nothing to quote at all', () => {
    // Inventing warmth about an entry we cannot describe is worse than the ordinary card.
    expect(nothingDetected({ entries: [{ id: 'e1', status: 'enriched' }] })).toBeNull();
    expect(nothingDetected({ entries: [{ id: 'e1', status: 'enriched', transcript: '  ' }] })).toBeNull();
    // Punctuation only — nothing survives the trim, so there is no phrase to quote.
    expect(nothingDetected({ entries: [{ id: 'e1', status: 'enriched', transcript: '...' }] })).toBeNull();
  });

  it('quotes short enough to stay a question on a 19pt centred card', () => {
    expect(FIRST_SESSION_EXCERPT_CHARS).toBeLessThanOrEqual(80);
  });
});

describe('a transcript that is only punctuation', () => {
  /**
   * Found by two review bots independently. `quotable` documents that nothing surviving
   * means an empty string, and the short path honoured that — but the long path appended
   * the ellipsis unconditionally, so a punctuation-only transcript over the excerpt limit
   * came back as '…'. That is truthy, so the fallback quoted it and the card would have
   * read: What else was going on when you said "…"?
   *
   * Both lengths are pinned, because the bug was the two paths DISAGREEING rather than
   * the long one alone. Driven through the public API on the no-parts/no-mentions path,
   * which is the only way this string reaches a user.
   */
  const grounded = (transcript: string) =>
    firstSessionPrompt(
      input({
        entries: [{ id: 'e1', status: 'enriched', transcript }],
        parts: [],
        mentions: [],
        prompts: [],
      }),
    );

  it('offers nothing for a long punctuation-only transcript', () => {
    expect(grounded('.'.repeat(100))).toBeNull();
  });

  it('offers nothing for a short one either — the two paths must agree', () => {
    expect(grounded('...')).toBeNull();
  });

  it('still quotes a long transcript that has real words in it', () => {
    const out = grounded('I kept checking my phone all evening and could not settle at all tonight');
    expect(out?.text).toContain('…');
    expect(out?.text).not.toContain('"…"');
  });
});

describe('firstSessionPrompt — after a journal import (GOO-784, GOO-621)', () => {
  const IMPORTED = { id: 'imp1', status: 'enriched', title: 'Old notes', transcript: 'Synthetic past writing.', source: 'import' };
  // The take as the feed maps it: its entry_parts by name. Prompts carry no payload, as the server
  // writes them (only a quote-back carries a source entry, and that is always an older one).
  const TAKE = { ...ENTRY, source: 'take', parts: [{ name: 'Caretaker' }] };
  const CARETAKER = { id: 'p1', name: 'Caretaker' };
  const KEPT_FROM_IMPORT = { id: 'p2', name: 'Critic' };

  it('still fires for the first real take, however many imported entries sit beside it', () => {
    const out = firstSessionPrompt(
      input({
        entries: [TAKE, IMPORTED, { ...IMPORTED, id: 'imp2' }],
        parts: [CARETAKER, KEPT_FROM_IMPORT],
        prompts: [{ id: 'pr1', text: 'What is the Caretaker protecting you from?', targetKind: 'part', targetId: 'p1' }],
      }),
    );
    expect(out).toEqual({ id: 'pr1', text: 'What is the Caretaker protecting you from?', subject: { kind: 'part', id: 'p1' } });
  });

  it('matches the take’s part by name whatever its case or spacing', () => {
    const out = firstSessionPrompt(
      input({
        entries: [{ ...TAKE, parts: [{ name: ' caretaker ' }] }, IMPORTED],
        parts: [CARETAKER],
      }),
    );
    expect(out?.id).toBe('pr1');
  });

  it('does not fire with imports alone: an import is not a first session', () => {
    expect(firstSessionPrompt(input({ entries: [IMPORTED] }))).toBeNull();
  });

  it('does not fire once there are two takes, imports or not', () => {
    expect(firstSessionPrompt(input({ entries: [TAKE, { ...TAKE, id: 'e2' }, IMPORTED] }))).toBeNull();
  });

  it('skips a prompt about a part the take is not linked to: it came from the imported writing', () => {
    const out = firstSessionPrompt(
      input({
        entries: [TAKE, IMPORTED],
        parts: [CARETAKER, KEPT_FROM_IMPORT],
        prompts: [
          { id: 'old', text: 'From the import', targetKind: 'part', targetId: 'p2' },
          { id: 'take', text: 'From the take', targetKind: 'part', targetId: 'p1' },
        ],
      }),
    );
    expect(out?.id).toBe('take');
  });

  it('skips person prompts: no client row ties a person to the take', () => {
    const out = firstSessionPrompt(
      input({
        entries: [TAKE, IMPORTED],
        parts: [CARETAKER],
        mentions: [{ id: 'm1' }],
        prompts: [
          { id: 'person', text: 'What is alive with Robin?', targetKind: 'person', targetId: 'm1' },
          { id: 'take', text: 'From the take', targetKind: 'part', targetId: 'p1' },
        ],
      }),
    );
    expect(out?.id).toBe('take');
  });

  it('waits while the take has a part and no prompt names it yet', () => {
    expect(
      firstSessionPrompt(
        input({
          entries: [TAKE, IMPORTED],
          parts: [CARETAKER, KEPT_FROM_IMPORT],
          prompts: [{ id: 'old', text: 'From the import', targetKind: 'part', targetId: 'p2' }],
        }),
      ),
    ).toBeNull();
  });

  it('grounds in the take itself when it has no part of its own, whatever the import brought in', () => {
    const out = firstSessionPrompt(
      input({
        entries: [{ ...TAKE, parts: undefined }, IMPORTED],
        parts: [KEPT_FROM_IMPORT, { id: 'p3' }],
        mentions: [{ id: 'm1' }],
        prompts: [
          { id: 'old', text: 'From the import', targetKind: 'part', targetId: 'p2' },
          { id: 'person', text: 'What is alive with Robin?', targetKind: 'person', targetId: 'm1' },
        ],
      }),
    );
    expect(out).toEqual({ id: null, text: 'What more is there to “A restless evening”?', subject: { kind: 'entry', id: 'e1' } });
  });

  // A returning user's takes can sit below a full page of imports: every import is stamped at
  // admission, so 20 imports fill the first page and the veteran's 25 takes are off it.
  const TWENTY_IMPORTS = Array.from({ length: 20 }, (_, i) => ({ ...IMPORTED, id: `imp-${i}` }));
  const at = (ms: number) => new Date(ms);

  it('does not fire for a veteran whose older takes an import pushed off the page', () => {
    const olderTakes = Array.from({ length: 25 }, (_, i) => ({ id: `old-${i}`, createdAt: at(i) }));
    const out = firstSessionPrompt(
      input({
        entries: [TAKE, ...TWENTY_IMPORTS],
        parts: [CARETAKER],
        hasMoreEntries: true,
        livedTakes: [{ id: TAKE.id, createdAt: at(100) }, ...olderTakes],
      }),
    );
    expect(out).toBeNull();
  });

  it('does not fire on a page full of imports with more to load when the takes could not be read', () => {
    expect(firstSessionPrompt(input({ entries: [TAKE, ...TWENTY_IMPORTS], parts: [CARETAKER], hasMoreEntries: true, livedTakes: null }))).toBeNull();
  });

  it('still fires for a new account whose server list holds just this take, or not yet even that', () => {
    const page = { entries: [TAKE, ...TWENTY_IMPORTS], parts: [CARETAKER], hasMoreEntries: true };
    expect(firstSessionPrompt(input({ ...page, livedTakes: [{ id: TAKE.id, createdAt: at(1) }] }))?.id).toBe('pr1');
    expect(firstSessionPrompt(input({ ...page, livedTakes: [] }))?.id).toBe('pr1');
  });
});
