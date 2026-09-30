import { RECALL_COPY } from '../../components/recall/recallCopy';
import type { RecallOutcome } from '../recallOutcome';
import { type RecallCitation, recallView, viewAfterPreflight } from '../recallView';

// GOO-788: every outcome's view. No answer is shown without an entry to open, and the refusals
// that must not be retried show no retry.

const entryChip: RecallCitation = {
  id: 'e1',
  kind: 'entry',
  label: 'Garden',
  a11yLabel: 'Open entry: Garden',
  href: { pathname: '/entry/[id]', params: { id: 'e1' } },
};
const partChip: RecallCitation = {
  id: 'p1',
  kind: 'part',
  label: 'The Planner',
  a11yLabel: 'Open part: The Planner',
  href: { pathname: '/part/[id]', params: { id: 'p1' } },
};

const ANSWERED: RecallOutcome = { kind: 'answered', text: 'You wrote about the garden.', citeIds: ['e1', 'p1'] };

describe('recallView', () => {
  it('shows an answer with its chips when an entry chip resolves', () => {
    expect(recallView(ANSWERED, [entryChip, partChip])).toEqual({
      tone: 'answer',
      body: 'You wrote about the garden.',
      showRetry: false,
      showSupportResources: false,
      citations: [entryChip, partChip],
    });
  });

  // The answer held up; its entries are just gone from this device, so "didn't hold up" is false.
  it('never shows an answer without an entry to open, and says its entries are gone', () => {
    for (const chips of [[], [partChip]]) {
      expect(recallView(ANSWERED, chips)).toEqual({
        tone: 'failed',
        body: RECALL_COPY.sourceGone,
        showRetry: false,
        showSupportResources: false,
        citations: [],
      });
    }
  });

  it('shows thin with its hint and no retry', () => {
    expect(recallView({ kind: 'thin' }, [entryChip])).toEqual({
      tone: 'thin',
      body: RECALL_COPY.thin,
      hint: RECALL_COPY.thinHint,
      showRetry: false,
      showSupportResources: false,
      citations: [],
    });
  });

  it('offers a retry only for a failure that answered nothing', () => {
    expect(recallView({ kind: 'failed', canRetry: true }, [])).toMatchObject({
      tone: 'failed',
      body: RECALL_COPY.failed,
      showRetry: true,
    });
    expect(recallView({ kind: 'failed', canRetry: false }, [])).toMatchObject({
      tone: 'failed',
      body: RECALL_COPY.failedFinal,
      showRetry: false,
    });
  });

  it.each([
    [{ kind: 'invalid_question' }, RECALL_COPY.invalidQuestion],
    [{ kind: 'rate_limited' }, RECALL_COPY.rateLimited],
    [{ kind: 'cooldown' }, RECALL_COPY.cooldown],
    [{ kind: 'empty_question' }, RECALL_COPY.emptyQuestion],
    [{ kind: 'withdrawn' }, RECALL_COPY.withdrawn],
  ] as [RecallOutcome, string][])('shows %o as a notice with no retry', (outcome, body) => {
    expect(recallView(outcome, [entryChip])).toEqual({
      tone: 'notice',
      body,
      showRetry: false,
      showSupportResources: false,
      citations: [],
    });
  });

  it('shows the support line with the crisis resources', () => {
    expect(recallView({ kind: 'support' }, [entryChip])).toEqual({
      tone: 'support',
      body: RECALL_COPY.support,
      showRetry: false,
      showSupportResources: true,
      citations: [],
    });
  });

  it('throws on an outcome it does not know, rather than showing nothing', () => {
    expect(() => recallView({ kind: 'something_new' } as unknown as RecallOutcome, [])).toThrow(
      'Unknown recall outcome',
    );
  });

  describe('viewAfterPreflight', () => {
    const answer = recallView(ANSWERED, [entryChip, partChip]);
    const cooldown = recallView({ kind: 'cooldown' }, []);

    it('keeps an answer on screen and shows a notice under it', () => {
      expect(viewAfterPreflight(answer, cooldown)).toEqual({ ...answer, notice: RECALL_COPY.cooldown });
      const empty = recallView({ kind: 'empty_question' }, []);
      expect(viewAfterPreflight({ ...answer, notice: RECALL_COPY.cooldown }, empty)).toEqual({
        ...answer,
        notice: RECALL_COPY.emptyQuestion,
      });
    });

    it('replaces anything that is not an answer, and never keeps an answer for a non-notice', () => {
      expect(viewAfterPreflight(null, cooldown)).toBe(cooldown);
      const thin = recallView({ kind: 'thin' }, []);
      expect(viewAfterPreflight(thin, cooldown)).toBe(cooldown);
      const support = recallView({ kind: 'support' }, []);
      expect(viewAfterPreflight(answer, support)).toBe(support);
      expect(viewAfterPreflight(answer, thin)).toBe(thin);
    });
  });
});
