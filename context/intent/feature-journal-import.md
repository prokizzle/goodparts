# Feature: Bringing In Past Writing

## What

A person who already keeps a journal elsewhere can bring some of it in, so the app starts
from their history rather than from nothing. It is offered from home's **More ways to begin**
and from the last onboarding step (**Bring in past writing**), and it needs no microphone.

1. **Choose the writing.** Pick an export file from Day One (JSON), Reflection (CSV) or
   Rosebud (Markdown), or paste text. The app works out which it is from the file's name, its
   type or what it contains, including a pasted CSV whose header is quoted. A zip is not
   opened; the person is told to pick the JSON inside it. A file too large to be any journal
   worth reading is refused before it is read, and the app's temporary copy of a picked file
   is always deleted.
2. **Review before anything is sent.** Each account can bring in one set of past writing, up
   to 50 entries (the newest kept) within fixed length limits. The review applies every one of those limits first, so a
   confirmed import is never refused for size. It shows how many entries there are, the dates
   they were written, which have no date, a note for everything that was changed or left out,
   and each entry with **Leave out** and **Put back**. Characters the server cannot store are
   removed, with a note. A file that could not be read stays a failure and a partly read one
   is marked partial; neither is offered as ready.
3. **Only with cloud storage turned on.** Nothing is sent before Confirm, and not then unless
   the person has allowed their journal to be stored and analysed in the cloud. Until they
   have, the reviewed writing stays on the phone beside a small note with the switch, or a
   way to check again when the app could not tell.
4. **After it is sent.** The screen shows the entries being processed. The parts it notices in
   the writing are offered as suggestions, never added on their own: **Keep**, **Rename**
   then keep, **Not this**, or **Let all of these go**. Nothing joins the parts map until it
   is kept. Every one of these controls, including the name field and its **Keep with this
   name** and **Cancel**, is spoken with the part's name, so two suggestions being renamed at
   once can be told apart.

Imported entries stay marked apart everywhere. They say **From your past writing**, are dated
by when they were written (or **Imported** when the export gave no date), and are never
offered to share. On a part's **Where it showed up**, a kept quote from past writing is placed
by when it was written; a part with many kept imports still shows its newest lived
appearances among the 100 most recent, because the list is cut by when each was written, not
by when it was linked. Counts of how the person journals — the first-session prompt, the
streak and last-entry label, whether the account is new — count lived entries only.

## Why

A journal that starts empty has nothing to notice. Someone with years of writing elsewhere
should not have to start over to see their parts, but their history is also the most private
thing they could hand over, so the review shows exactly what will leave the phone, and nothing
leaves without the cloud grant. Parts are only suggested because past writing was not made in
this app's frame, and a map the person did not agree to would read as the app deciding who
they are. Keeping imports marked apart stops history brought in from passing as sessions lived
here.

## Acceptance Criteria

- [x] Day One JSON, Reflection CSV and Rosebud Markdown exports can be picked or pasted, and
      a quoted CSV header is recognised.
- [x] An over-size file, or one whose size cannot be read, is refused unread, and the picked
      file's temporary copy is deleted.
- [x] The review applies every limit before confirm and lets each entry be left out or put back.
- [x] Nothing is sent without the cloud storage grant, and a refused confirm says nothing was sent.
- [x] Parts from imported writing are suggestions until kept, and every suggestion control names
      its part for screen readers.
- [x] Imported entries are marked, dated by when they were written, and never offered to share.
- [x] A part's appearances are ordered and limited by when each was written.

## Related

- [Project Intent](project-intent.md)
- [Onboarding](feature-onboarding.md) — the last step offers this
- [IFS Parts](feature-ifs-parts.md) — where kept suggestions and imported appearances land
- [Privacy Controls](feature-privacy-controls.md) — the cloud storage switch this waits on
- [Backend decision 017: Day-zero import accounting](../../../../backend/context/decisions/017-day-zero-import-accounting.md)
- [Backend decision 020: Suggest-only import sources](../../../../backend/context/decisions/020-suggest-only-import-sources.md)

## Status

- **Created**: 2026-10-08 (Phase: Build)
- **Status**: Active (GOO-784, GOO-621)
