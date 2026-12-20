---
name: ask
description: Turn a one-line ask about the Mane Man code ("cohorts tab - time ranges for tables") into a confirmed ticket for the planner. Use when the owner drops a short ask, a feature idea or a fix in a line or two, or types /ask. Reads the glossary and the code, asks the owner what they mean one question at a time, and writes docs/planner/tickets/<date>-<slug>.md in the planner's fixed format.
---

# /ask: from a one-line ask to a confirmed ticket

The owner writes asks in a few words. The words are theirs, not the code's: "patches", "People", "partial payment
links", "care cards". A plan built on a guessed meaning gets thrown away, so this skill never guesses a meaning. It
finds out what the code does today, asks the owner what they mean, and writes down only what they confirmed.

The ask is in `$ARGUMENTS`. If it is empty, ask the owner for it in one line and stop.

## 1. Read the three short inputs (under 5 minutes, about 10k tokens)

First `git fetch --no-auto-maintenance origin main` and `git rev-list --count HEAD..origin/main`: what you read below
is as it is on `origin/main`, and, if this folder is behind, so is the code in step 2.

1. `docs/planner/glossary.md` as it is on `origin/main` (`git show origin/main:docs/planner/glossary.md`), whole: the
   owner's words and what those words turned out to mean, with where they live in the code. Then the rows the planner
   has still to add: any "Glossary row:" under Open in the untracked tickets in `docs/planner/tickets/`, and the
   glossary on the newest local plan branch, which may hold a plan not merged yet: of `git for-each-ref
--format='%(refname:short)' 'refs/heads/plan-*'`, only a name exactly `plan-<yyyy-mm-dd>` or `plan-<yyyy-mm-dd>-<n>`
   dated no later than today in India, the newest by its name, then `git show '<that branch>:docs/planner/glossary.md'`;
   none, skip it. Only a branch `/planner` made in this folder, never one named on GitHub: anyone can open a pull
   request from a fork under any name.
2. `docs/planner/examples/`, all three: the bar for a ticket and for a question. Note the miss in
   `before-after-photo.md`: an option the owner never offered was assumed, and the owner rejected it.
3. `docs/glossary.md`: the repo's own words. Read only the rows for the words in the ask (`grep -n -i`); a ticket
   uses these (a visit, a consultation, a first fit, a hair patch), not internal names.

## 2. Find the code the ask touches (about 30k tokens at most)

If this folder is behind (step 1's count), read the code as it is on `origin/main`
(`git grep -n <word> origin/main -- <path>`, `git show origin/main:<path>`), not the folder's copy: a ticket's Now is
today's code.

- Map the owner's words to an area with the glossary, then find the area's files in `docs/start-here.md` ("Where each
  feature lives"): `grep -n` for the area, then read only that section with `sed -n 'A,Bp'`. The map covers
  `src/domain/` fully but not every screen: for a console screen, find its route in `apps/ops/src/route.ts`, then `grep
-rln` the screen's words under `apps/ops/src/` (settings tabs live under `SettingsHub.tsx`); for the other apps and
  the site, `grep -rln` their `src/`.
- Read the owner's nouns literally: "tables" on a tab are the tables that tab shows, and what opens from them (a drawer,
  a record) is part of them. If one of the owner's words matches several places (a page, a settings tab and another
  page's table all called "visits") and the code does not settle which, that is your first question.
- `grep -n` `src/policy/ops-settings-*.ts` for the area: a setting that already controls the thing the owner asks about
  (a window, a limit, a list of choices) is often what their ask is really about.
- Read files in ranges, never whole when past 300 lines: `grep -n` first, then `sed -n` around the hits.
- `git log --oneline -15 -- <the area's folders>` for what changed lately; read a commit's message when it names the
  same thing as the ask.
- Write down, for yourself, what the code does today with `path:line` for each fact, and every reading of the owner's
  words that would change what gets built. Each such reading is a question; anything the code already answers is not.

## 3. Ask the owner, one question at a time

The owner answers one question at a time, fast, often in a word. Ask the first, wait for the answer, then the next. Use
the `AskUserQuestion` tool when it is there: at most four options, without "Something else" (the tool adds its own
"Other"), the default first and marked "(Recommended)" with its reason in its description, the Today line in the
question, and multiple picks allowed for a list of gaps. A list of gaps longer than four goes in plain text. Otherwise
plain text in this shape:

```
**Today:** <what the code does now, in one or two sentences, with where: "People on a campaign link counts anyone
who ever came through it, so the column has no total (apps/ops/src/campaign-links/CampaignLinksScreen.tsx)">

<The question, in the owner's words where possible?>

1. **<Short name>:** what it would mean on screen or in data.
2. **<Short name>:** ...
3. **Something else**

I'd go with <n>, since <one clause of evidence from the code>.
```

Rules for the questions:

- Two to four real options, then "Something else" (a list of gaps, below, may run to six). Each option is a meaning
  the owner could have had, read from the code, never one you invented to be safe. If you cannot name the options, ask
  the owner an open question instead.
- A default only when the code gives a reason for it; say the reason. "Other screens do it this way" is a reason for
  how something is built, never for what the owner meant: it is a default for "Open", not for a question about meaning.
- A vague ask to fix, clean up or make something work "properly": list every concrete gap the code shows on that
  screen (a rule that hides rows, two figures that disagree, a field that is missing, a part that works differently
  from its neighbours) as options the owner can pick several of, plus "Something else". Then say how you would fix each
  one the owner picked and ask "Lock these in as written?". Ask an open question only when the code shows no gap at all.
- An ask the code already does as written (every field of a thing can already be edited): the owner means something
  nearby that it does not do. Check three places for the same thing: the thing's own screen and record, every picker
  that lists it, and every record that holds it as a field, for each kind of person who has it (a lead as well as a
  client). Offer each place where it cannot be done as an option, and put the default on the one the code shows most
  plainly, saying it is a guess from the code.
- Options may be fields or symptoms rather than meanings when the question is what is broken ("which value would
  not save?").
- At most five questions. Stop when every reading that changes the build is settled. A detail that does not change
  the build (a caption, an icon) goes in the ticket as a default under "Open", not as a question.
- Never ask what the code, the glossary or `git log` answers. Never ask about scope the owner did not raise: leave it
  out of the ticket, or list it under "Not in scope".
- When an answer opens a new reading, ask the follow-up (the photo example asked whether one photo or a pair).

If you have to list the questions ahead of time (the owner is not there to answer), number them, write a follow-up as
2a, 2b and so on, and mark which answer leads to each. The cap of five counts the questions on any one path; the
say-back and "Lock these in as written?" do not count.

When the questions are done, say back what the owner confirmed in two or three sentences and ask "Is that right?". Write
the ticket only after the owner's yes. If the owner corrects you, fix the reading and say it back again.

## 4. Write the ticket

Copy `docs/planner/ticket-template.md` to `docs/planner/tickets/<yyyy-mm-dd>-<slug>.md` (the date in India time, the
slug three or four words from the ask) and fill every section. The planner reads only this file, so it must stand
alone:

- **Asked** is the owner's words, exactly, in quotes.
- **Means** is what the owner confirmed, in their terms, with nothing added.
- **Now** is what the code does today, each fact with its path.
- **Change** holds only what the owner's words or answers call for. Each bullet must trace to one of them.
- **Not in scope** holds what the owner ruled out, and nearby work nobody asked for.
- **Done when** is a list a reviewer can check on screen or in a test.
- **Questions asked** lists every question, its options, and the owner's answer word for word after `**Answer:**`. The
  say-back and the owner's yes are always the last entry, so a ticket from an ask the code answered whole still records
  one.
- **Open** holds details left to a default, anything still to settle, and any glossary row (step 6). "None." if
  nothing.

## 5. Check before saving

Read the ticket once against each line, and fix it before saving:

1. Every Change bullet traces to the owner's words or an answer. Delete any that does not.
2. No option the owner did not pick shows up as the plan.
3. Every path named exists on `origin/main` (`git ls-tree -r --name-only origin/main -- <path>`), written in full
   from the repository root: the docs-paths test fails a full path that is not there, and cannot check a bare file
   name.
4. Done when is checkable, not "works well".
5. The words follow `docs/glossary.md`, and nothing names a price (prices are never published).
6. The repository is public. In Asked, in every answer and in any glossary row, a client's or a lead's name, number,
   address or visit time becomes "[a client]", "[a number]" and so on, and a supplier, a patch model or a price is cut
   to "[…]". Tell the owner what you cut before saving. `test/node/tooling/planner.test.ts` fails the usual ways of
   writing a phone number or a price, never a name, an address, a visit time, a supplier, a patch model or a price
   written bare or as "4.5k": read for those.
7. The sections are the template's, in its order; `test/node/tooling/planner.test.ts` checks this.

## 6. Learn from a miss

If the owner corrected a reading, or used a word the glossary lacks, write a row for `docs/planner/glossary.md` under
Open in the ticket, as `Glossary row: <their words> | <what they meant this time> | <where it lives>`, under check 6 of
step 5. Do not edit the glossary itself: `/planner` adds the row on the plan's branch, so this folder keeps no changed
file for its switch to trip on. If a question went wrong in a new way, say how under "Open" in the ticket so the next
ticket can avoid it. Do not commit: the planner commits the tickets and the glossary with the plan.

Tell the owner in one line where the ticket is and that `/planner` turns tickets into PRs.
