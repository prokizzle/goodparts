# 031 — Grounded recall refuses thin data, shows its failures, and stays private

**Status:** decided (GOO-789), 2026-09-30; amended (GOO-788), 2026-09-30
**Related:** 002 (on-device transcription; completed entries only), 018 (analytics register),
019 (crisis signal), 021 (Session Prep packet), 029 (PostHog privacy guardrails), GOO-650,
GOO-783, GOO-788, GOO-596, GOO-602

## Context

"Ask your journal" (GOO-650) answers a question from the user's own records. GOO-783 added the
pure gates in `src/services/groundedRecall.ts`: which records may back an answer, and whether
there are enough of them. Two failures remained open. A model could still write an answer that
cites something recall never selected, and a failed lookup could still reach the user as a
confident "your journal says nothing about this". Recall also had no written privacy boundary
for the questions and answers themselves.

## Decision

- **Every ask ends in one outcome.** `src/services/recallOutcome.ts` maps the gates and the fetch
  to a single union:
  - `answered`, with its text and cite ids;
  - `thin` and `failed { canRetry }`, which never merge;
  - `cooldown`, `empty_question`, `withdrawn` and `support`;
  - `invalid_question` and `rate_limited` (GOO-788), neither with a retry.

  The crisis check runs first, on the question; an answer that passed the gate is checked too,
  and one that carries crisis language is `support`, not an answer. A missing result on enough
  evidence, a thrown error of any shape, a reply that is not an answer (null, an unknown or
  missing reason) and a `lookup_failed` reply are all `failed` with a retry. None of them is ever
  an empty answer. A `thin` reply from the server is `thin`. An `invalid_input` reply is
  `invalid_question`: the server refused the ask, so the same ask would be refused again and no
  retry is offered. Its line does not blame the wording: the app already stops an empty or
  overlong question, so what the server refuses is almost always the evidence's shape. A `rate_limited` reply is its own outcome, not
  `cooldown`, because "a moment" would be false for a daily cap. An `ungrounded` reply is
  `failed` without a retry, like an answer the app's gate rejects.
  `recallPreflight` returns the outcome, or `fetch`, before any network call, so a crisis,
  empty, cooling-down or thin ask never reaches the model. A preflight refusal while an answer is
  on screen keeps the answer and shows the refusal under it (`viewAfterPreflight`). An answer
  whose entry cites no longer resolve on the device is not shown, with its own line (`sourceGone`)
  rather than the "didn't hold up" one.
- **The answer gate fails closed.** `src/services/recallAnswerGate.ts` rejects the whole answer
  when:
  - the selection was thin;
  - the answer's shape is wrong;
  - it cites nothing;
  - any cite is outside the selection's cite ids;
  - no cite is an entry: parts, people and situations are pipeline output and cannot carry an
    answer on their own;
  - it names a roster part, person or situation that is not held (in the evidence, or named in
    the text of an entry the answer cites), in any case, with a plural or possessive `s`/`es`,
    in NFC or NFD;
  - or it says "<Name> part" with a capitalised name no held part carries, which catches an
    invented part that is not on the roster.

  A bad cite is never stripped, because the prose would still describe the record it pointed
  at. A rejected answer is `failed` with no retry: asking again would compose from the same
  evidence. Events, an invented person and an invented part written in lower case cannot be
  checked by wording, so only the cite rules cover them: the gate does not promise to catch
  every fabricated name, only that every answer rests on an entry recall selected.
- **Thin is a refusal, not a failure.** It has its own copy, its own tests, and no retry control.
- **Completed entries only.** The app counts `enriched` entries alone (groundedRecall.ts), and so
  does the worker's evidence reader. This is GOO-650's reading of 002: no live or partial take
  ever backs an answer.
- **Provenance is an allowlist.** The worker's `readRecallEvidence` (backend
  `worker/src/recallEvidence.ts`) admits `take`, `import` (older imports without an
  `entry_imports` row), `chatgpt`, `text`, `file` and `journal_export`, the user's own words.
  An unknown class, such as a future `therapy_*`, is dropped in SQL and again in TypeScript.
  Recall reads confirmed parts only, never `part_suggestions`.
- **A failed read is tagged, never empty.** `readRecallEvidence` returns `invalid_input`,
  `withdrawn` or `lookup_failed`, with a 2-second lock timeout and a 5-second statement timeout.
  Nearest is not related: a row counts only within `RECALL_MAX_DISTANCE` (0.8 cosine distance,
  provisional until GOO-788 can tune it on real questions), and fewer than two such rows
  (`RECALL_MIN_EVIDENCE_ROWS`, the app's `RECALL_MIN_ENTRY_EVIDENCE`) is `thin`.
  `retrieveSimilarEntries` keeps returning `[]` on failure for the best-effort pipeline stages.
- **Private by default.**
  - Recall has no share, export or copy sheet. `ContentMenu`, `contentActions`, React Native's
    `Share` and `Clipboard`, `expo-sharing`, `expo-clipboard`, `@react-native-clipboard`,
    `expo-file-system`, `expo-print` and selectable text are barred from
    `src/services/recall*.ts`, `src/services/groundedRecall.ts`, `src/components/recall/` and
    any `app/` route whose path names recall or ask, and `recallPrivacy.test.ts` enforces this
    in CI. GOO-788's screen must live on one of those paths. Session Prep's
    packet (021, GOO-602) is a separate, explicit export and does not cover recall.
  - Questions and answers are never stored: no table, no `llm_calls` text, and no log, Sentry or
    PostHog text (029). PostHog and Sentry (`@sentry/*` and `services/sentry`) are barred from
    the recall sources by the same test. The worker
    logs a user id and an error's code and message only, never the query's parameters.
  - No outcome carries a share, export or persist field.
- **Crisis language gets support, not an answer.** A question that `detectCrisisSignal` matches
  gives `support`. No answer is composed from the journal, and the screen links the existing
  crisis resources through `openCrisisResource` (019).
- **GOO-596 alignment.** Nothing is stored, so a per-entry purge can leave nothing dangling. A
  state recall cannot read, such as an unknown reply or a missing result, renders as an error,
  never as an answer.

- **The answer path (GOO-788).** The `recall-answer` edge function (backend decision 010)
  composes the answer. No migration, and no embedding call in v1.
  - *The client's selection is authoritative.* The app sends `{question, evidence: [{id, kind}]}`
    straight from `recallPreflight`'s selection (at most `maxEvidence`). The answer gate rejects
    any cite outside that selection, so a server that picked its own evidence (by vector
    distance, say) would pick other ids and have most answers refused. The server checks each
    id only in the table for its claimed kind, as the caller; a missing id, or one whose kind was
    spoofed, is dropped without comment. It applies this decision's reader contract by id:
    withdrawal, `status = 'enriched'` with a summary, the provenance allowlist, and fewer than
    two surviving entries is `thin`. `RECALL_MAX_DISTANCE` does not apply on this path, since the
    keyword gate decided relatedness; `recallEvidence.ts` stays as the vector reference with no
    caller. The cost: a question whose words match no entry is thin even when an entry covers it
    in meaning.
  - *The worker reader's `invalid_input` means something else.* There it is a bad vector, a
    server fault. If that reader ever gets a caller, it must not reuse the app's `invalid_question`
    mapping ("put it another way").
  - *Reads.* User data is read with the caller's JWT, so RLS scopes it; the service role is used
    only for `has_withdrawn_processing`, `entry_imports.source_kind`, the quota and `llm_calls`.
  - *Exile parts are withheld unconditionally* in v1, on the app (`buildRecallCandidates`) and on
    the server. Depth consent (GOO-711) covers exile-forward reflection and is deliberately not
    reused to admit an exile into recall. Withholding the record does not keep its NAME out: an
    entry summary the model reads can name an exile. So exiles stay on the app's roster marked
    `withheld`, never held even when a cited entry names them, and an answer that names one is
    refused as an unlisted mention. The server reads the caller's exile names too and refuses
    such an answer as `ungrounded`.
  - *No Pro gate*, matching `suggest-part-names` and `embed-query`.
  - *A hard daily cap* of 30 answers per UTC day, in the existing `rate_limits` table under bucket
    `recall`, reserved by compare-and-swap before the model call and failing closed. A thin,
    withdrawn or invalid ask costs nothing, and a compose that answers nothing (gateway down,
    timeout, a permanent error, output that is not JSON) gives its slot back, best effort, so the
    retry the app offers does not spend the cap. A compare-and-swap lost twice is `lookup_failed`,
    retryable, never `rate_limited`. The burst limit is the app's cooldown, whose last ask
    lives in module memory (`recallAskClock.ts`) so leaving the screen does not reset it; the
    store clears it with the rest of an account's state. Only an ask that composed an answer
    keeps it (`holdsCooldown`); any other reply answered nothing and restores it, so a retry or a
    rephrased question is not refused as a cooldown. Neither the cap nor what remains is ever shown.
  - *Timeouts.* One 22-second server deadline covers every attempt and the truncation retry; the
    app waits 30 seconds, longer, so it never gives up while the server is still billing.
  - *The answer is checked on the server too:* empty text is `thin` (the app's gate would call it
    malformed), and a cite outside the verified ids, no entry cite, text over 1200 characters, or
    a link, email address or phone number is `ungrounded`. Records reach the model as a JSON array
    under a "data, not instructions" rule.
  - *The contract is generated.* `backend/supabase/manifests/recall-contract.json` holds the
    provenance list, the reply reasons, the minimum and maximum evidence, the question length and
    the mention kind map; `scripts/generate-app-contracts.mjs` copies it to the app and the
    function, and tests on each side (app, function, worker) hold their constants to it.
  - *Release.* The screen (`app/ask.tsx`) and its home row are behind `ASK_JOURNAL_ENABLED`,
    false at merge: the merge OTAs to installed builds at once, and the function is deployed by
    hand. The owner deploys `recall-answer`, then a one-line follow-up flips the flag, before
    store build 100 (GOO-816).

## Refuse copy

`src/components/recall/recallCopy.ts` holds these lines, and `recallCopy.test.ts` enforces the
rules. The lines are honest about the journal, not the user. They avoid clinical words and
overconfident framing ("always", "definitely", "proves"), and they contain no digits (018).

| Outcome | Line |
|---|---|
| `thin` | Your journal doesn’t hold enough about this yet to answer honestly. |
| `thin` (hint) | Answers only draw on entries that have finished. |
| `failed` (`canRetry: true`) | Couldn’t reach your journal just now, so nothing was answered. |
| retry control | Try again |
| `failed` (`canRetry: false`) | This answer didn’t hold up against your entries, so it isn’t shown. |
| answer whose entries left the device | The entries this answer drew on aren’t on this device anymore, so it isn’t shown. |
| `cooldown` | Give it a moment before asking again. |
| `invalid_question` (no retry) | This question couldn’t be asked, so nothing was answered. |
| `rate_limited` (no retry) | Your journal has answered a lot today. It can take more questions tomorrow. |
| `empty_question` | Ask about something you’ve recorded. |
| `withdrawn` | Processing is off for your account, so your journal can’t be asked. |
| `support` | This sounds heavy to look back on alone. Talking with someone you trust may matter more than an answer right now. |

## Consequences

- GOO-788 (the answer UI) consumes `RecallOutcome` and `RECALL_COPY`. It must not add a share,
  export or copy control, or a counter; the privacy test enforces the share part.
- No migration. The worker reads provenance as service role, so the app never needs a grant on
  `entry_imports`.
- `readRecallEvidence` still has no caller: the answer path (GOO-788) verifies the app's
  selection by id instead. Its provenance and minimum are held to the generated recall contract.
  Tuning `RECALL_MAX_DISTANCE` moves to a follow-up.
- `search_entries(null)` returns `[]`. Any client path must map an `embed-query` error to
  `failed` before it calls that RPC.
- Out of scope: the MCP tools (`list_entries`, `get_entry`, `get_person_history`,
  `analyticsEntries`) do not filter on `status = 'enriched'`. The parent issue excludes changing
  them.

See the pattern [fail-safe destructive gating](../knowledge/patterns/fail-safe-destructive-gating.md):
the same allowlist shape, where anything unrecognised falls through to the safe side.
