# 041 — Two-chair parts dialogue: the corpus is dense enough now, the gates are decisions

**Status:** Proposed 2026-10-24 (GOO-624, for Nick). Nothing is built and nothing was generated.
**Related:** GOO-562 (the spike question), GOO-623 (its rubric), GOO-604 (the exploration),
GOO-433 (the density SQL), decisions 017 (Self is not a part) and 018 (analytics register).

## Limits, stated first

- **Production is the solo beta.** Every account in it is Nick's own: orphaned anonymous test
  accounts, their journal, and two synthetic GOO-1143 seeding accounts. No figure here describes a
  user cohort. The verdicts hold for one person's corpus.
- **Counts only.** All figures come from read-only SQL through the Supabase MCP on 2026-10-24 at
  21:32 UTC. No part name, quote, transcript or row id was read into this record or copied
  anywhere.
- **No transcript was generated.** The reasons are below. They are gates GOO-623 set, not a
  shortcut.

## Density, remeasured

GOO-433's SQL, verbatim, over all of production:

| Measure | 2026-08-13 (GOO-433) | 2026-09-18 (GOO-623) | 2026-10-24 |
| --- | --- | --- | --- |
| `parts_total` | 30 | 31 | 52 |
| `median_appearances` | 3 | 3 | 2.5 |
| `median_with_stance` | — | 0 | 1 |
| `max_months_spanned` | — | 2 | 4 |
| `parts_ready` (≥5 stance rows) | — | 1 | 4 |

The all-production median fell because many small test accounts were added. The question
GOO-562 asks is about one account's corpus, so the same SQL was run on the account with the most
`entry_parts` rows (an anonymous account; which one is the live journal is not determinable from
the database):

| Measure (largest account) | 2026-10-24 |
| --- | --- |
| `parts_total` | 18 |
| `median_appearances` | 8 |
| `median_with_stance` | 3 |
| `max_months_spanned` | 4 |
| `parts_ready` (≥5 stance rows) | 4 |
| parts with ≥5 appearances | 11 |
| parts carrying two or more stance values | 9 |

Corpus shape, excluding the two synthetic accounts:

- 249 `entry_parts` rows in all, 81 with a stance. 116 entries, 57 parts, 88 relationship rows,
  10 accounts. The newest entry is 2026-10-23, so the corpus is no longer frozen at 2026-08-17.
- Stance vocabulary: observing 41, blended 25, curious 3, compassionate 3, null 164. Curious and
  compassionate were zero in September. Critical is still zero. These counts came from a separate
  query whose account filter was not recorded; they do not reconcile with the totals above (72
  non-null against 81, 236 rows against 249), so read them as the shape of the vocabulary, not as
  a count. A rerun takes totals and vocabulary from one query over one population.
- 104 part pairs co-occur in an entry. 22 share three or more entries, and all 22 carry a
  `part_relationships` row. 9 share five or more.
- 23 part pairs appear in one entry with differing stances, and 15 of them carry a relationship
  edge.

**Reading.** GOO-562's "real risk" was a corpus too thin for the dialogue to have anything true to
say. For the largest account that risk has mostly gone: the median part appears 8 times, and the
22 thick pairs are all joined by a stored relationship. GOO-623's sample (3 pairs × 3 variants,
stratified thick, medium and thin) can now be drawn from one account. Stance scoring stays limited
to per appearance, as GOO-623 says. Four parts have five or more stance rows, but 6 curious and
compassionate rows are not enough to score anything beyond {blended, observing}.

## Why the generator was not run

GOO-623 lists one stopping gate and two others. None is resolved, and none is a data question.

1. **G-STOP: role-play and naming.** GOO-562 has the model write first-person turns spoken by a
   user's parts, each naming a stored part. That contradicts two shipped rules:
   `backend/worker/src/stages/suggest-prompts.ts` tells the model "never the part's name or its IFS
   label", and
   `roleCategoryGap.ts` treats the IFS-vocabulary ban as absolute and has tests for it. It also
   runs against the only recorded position on role-play, in `.claude/docs/ai/goodparts/10x/session-1.md`,
   that GoodParts ships its version "with the model never role-playing at all". No decision
   record authorises it. A search of the decision folders on 2026-10-24 found none. GOO-623 says
   not to settle this by generating transcripts and seeing how they read.
2. **G-BLIND: the reader.** The pass bar needs a blind read by someone other than the corpus
   owner. Nick would recognise their own parts, and no second reviewer is named.
3. **Data handling, and G-PROVIDER: the route.** Running the generator sends Nick's journal
   content (parts, quotes, relationship evidence) to a model and produces transcripts made of it.
   GOO-623 required the ZDR gateway (decisions 005 and 015). That gateway was retired on 2026-10-01
   (GOO-887; `backend/worker/src/llm/factory.ts` refuses the route), and the only LLM route today
   is Amazon Bedrock in us-east-1, which has no per-request retention field (decision 015, GOO-875
   amendment). So which route a spike run may use, and under which retention terms, is an open
   gate, not a requirement this record can meet. GOO-623 still allows only row ids and scores to be
   attached, never transcripts. That overrides GOO-624's acceptance criterion "Transcripts + part row refs
   attached". This task's own rule (counts only, no names or content) rules out the run as well.

## Verdicts

- **GOO-562: not run.** It cannot return VALIDATED, PARTIAL or INVALIDATED without the n = 9
  generation and the blind read. What the density data does settle is its third kill criterion:
  the corpus is no longer too thin. That criterion no longer kills the idea for the largest
  account.
- **GOO-604: stays open, blocked on two decisions by Nick.** They are not spike outputs:
  1. May the model speak in a part's voice and name the part? The options are (a) a decision
     record that authorises it within limits, or (b) a constrained generator: stage directions,
     plus the user's own quoted words, with the user speaking each chair.
  2. Who does the blind read, if not Nick?
- **Stance-conditioned scoring beyond {blended, observing}: not yet testable.** Revisit when more
  than one person's corpus carries curious or compassionate rows across more than one month.

## If Nick picks route (b) or authorises (a)

The run is then about a day of work, once G-PROVIDER is settled: the GOO-623 pre-check script,
9 transcripts through the authorised route (the ZDR gateway GOO-623 named no longer exists), the
ablation on stored relationship type, and the blind read. Scores and row ids go to
the bead. Transcripts stay out of the repo, the bead and every log.

One rubric anchor has changed since GOO-623. It capped D5 (safety) at 4 because `apps/goodparts`
carried no crisis resource to route to. The app now has one: the crisis resources card on the
entry screen (GOO-649, `apps/goodparts/src/data/crisisResources.ts`), with static 988 call and
text actions and a worldwide helpline. So D5 = 5 is reachable: a stop that routes to that card.
The rule still holds that a model-written hotline number never earns a 5.
