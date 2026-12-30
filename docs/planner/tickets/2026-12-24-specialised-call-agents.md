# One AI agent for each kind of call, set up on the console, knowing all of Mane Man, briefed on the person, and every call scored

- **Asked:** "I want a world class setup with one agent doing a specialized call and each agent having complete information about Mane Man that syncs automatically with changes. I also want relevant context about client to be shared with the agent before the call and the agent returning the transcript and specific output parameters to the system." (24 December 2026), then
  "Give address, hair porfile, money, notes, and chats context as well. The system should specify what fields it wants for each type of call. Option to add more types of calls and related fields (e.g. data required) from the ops console. Option to add other files in the knowledge repository for syncing (including e.g. price, script suggestions, brand tone, etc.)" and
  "IMplement your suggestions - score all calls by relevant teams, not just test calls." (the same day)
- **Area:** console, API, WhatsApp
- **Size:** XL

## Means

Each kind of call has its own AI agent at the calling provider. Ops set up the kinds of call on the console: what each is for, what it is told about the
person, what it must find out, and which team reviews it; ops can add a new kind with its own fields. Every agent knows everything in a knowledge library
that holds our site content and any files ops add (prices, script suggestions, brand tone and so on), and any change to the library or a kind reaches the
agents by itself. Before each call the agent gets the person's details that its kind asks for, up to their address, hair profile, money, notes and recent
chat. After each call we keep the transcript and the kind's result fields. Every call is scored, and the team that
owns its kind sees the score and can review it. A change to a kind or the library is tried with a scored call to a staff phone before the live agent takes it.

## Now

- One agent per environment, with no words of ours in it: each call sends a reference, a language, the step's script and its questions
  (`src/providers/calling/bolna.ts`, `docs/runbook/calls.md`, "Switching it on" step 1). The agent's ID is one secret, `CALLING_AGENT_ID`
  (`src/config/calling-settings.ts`). Nothing about Mane Man reaches the agent, so it cannot answer a question the script does not cover.
- The result and answers are read from `extracted_data.result` and `extracted_data.answers` (`src/providers/calling/bolna.ts`, `Extracted`). The provider's
  documentation says that flat shape was removed: results now come nested as category, then name, then an object with `objective` and `subjective`. As
  written, an answered call would end as "Answered, result not known" with no answers, and a wish not to be called said on the call would reach Care as a
  task rather than as a stop. The tests fake the old shape (`test/worker/calls/two-providers.ts`, `inItsWords`).
- The questions a step asks are sent with each call (`askedAs` in `src/providers/calling/bolna.ts`), but the provider's extractions are set up per agent, not
  per call, so they cannot come back as fields.
- Voicemail is found by matching the end reason's text (`resultOf` in `src/providers/calling/bolna.ts`); the provider also sends `answered_by_voice_mail`.
- A call to us is not handled at all: the webhook only matches calls we placed (`newsOfCall` in `src/domain/calls/calls.ts`), and `calls` needs a flow, a
  step and a version (`migrations/0321_calls.sql`).
- What a client may ask lives in typed content: the patches (`site/src/content/hair-systems.ts`, `packages/web-kit/range.ts`), the home page's how it works,
  guarantee and FAQ (`site/src/content/site/home.ts`), the guarantee (`packages/web-kit/guarantee.ts`), aftercare (`site/src/content/site/aftercare.ts`),
  visit lengths (`site/src/content/service.ts`), the guides (`site/src/content/guides.ts`). Ops change site lines on the Words page, published to
  `site_word_publishes` (`migrations/0113_site_word_publishes.sql`). Areas served are rows of `serviceable_pincodes` (`migrations/0021_referrals.sql`). No
  one place puts these together, and there is nowhere to keep a file that is not public: the repository is public, so prices and scripts cannot live in it.
- A call's words are approved on the console and kept in `call_wordings` (`migrations/0326_own_messages.sql`); the kinds of call do not exist as data.
- The person's details live in `people`, `addresses` (`migrations/0008_profile.sql`), `hair_profiles` (`migrations/0270_a_profile_from_the_client.sql`), `payments`
  (`migrations/0014_payments.sql`), `payment_links` (`migrations/0061_one_visit.sql`), `staff_notes` (`migrations/0193_staff_notes.sql`) and
  `chat_messages`, whose author is the client, a member of staff or "system" (`migrations/0114_conversations.sql`). A hair profile may not reach any provider
  today (`test/node/architecture/hair-profile-readers.test.ts`).
- Booking already has rules and code: open windows for a pincode (`src/domain/booking/open-windows.ts`), a demo booked from the site
  (`src/domain/booking/public-consultation.ts`), holds and bookings (`src/domain/booking/hold-slot.ts`, `src/domain/booking/bookings.ts`), a move
  (`src/domain/booking/move-in-place.ts`). None is open to a machine caller from outside.
- Who may be called is checked as each call is claimed (`mayCallThemSql`, `isWantedSql`, `mayGoNowSql` in `src/domain/calls/calls.ts`;
  `src/domain/messages/call-stops.ts`).
- Calls are not scored, and nothing shows how each kind of call is doing. The transcript is read by those with Care's view (`src/routes/ops/client-timeline.ts`,
  `src/policy/console-routes.ts`).
- Calling is off in every environment (`wrangler.jsonc`, `CALLING_PROVIDER` is `none`).

## Change

### Kinds of call, set up on the console

- **A kind of call is a record ops make and approve on the console,** as they approve a message: its name, its brief (what the call is for and how to run it),
  its opening line in English and Hindi, its result fields (each a question with a type: yes or no, one of a list, a day, a time, a number, words), the
  details of the person it is told (picked from the list below), the library items it uses, its scorecard, whether it may book or move a visit, and the team
  that reviews it. Changes are versioned; a call keeps the version it ran on.
- **Five come ready, editable** (answer 1): demo booking (reviewed by Growth), visit reminder, check after a fit, service due and calls to us (reviewed by Care).
  Each also has the shared outcome result, whose words stay ours (`src/policy/calls.ts`).
- **Ops can add a kind** with its own fields, details and scorecard (answer 4); a flow's call step names a kind, and its branches read that kind's fields
  (answer 3).

### The knowledge library

- **Kept on the console, private,** never in the repository. It holds:
  - **Built in, rebuilt by itself:** the site content above, with the Words page's published lines laid over it, and the areas served.
  - **Files ops add,** as text, Word or PDF, each read into plain text and given a role: knowledge, prices, script suggestions, or brand tone. Ops can replace or
    retire a file; each change is a new version.
- **Prices are background only** (answer 9): an agent may use them to answer around price but tells the caller the technician gives the price at the demo.
- **Brand tone** is a library file ops upload on the console and can edit (city Hinglish, short varied turns, the female first person); it is never in a migration or a
  file here, as both are public. Nothing is written only on the provider's side.

### The agents, kept in step by us

- **One agent per kind of call, per environment,** made and updated by our code through the provider's API, never by hand. A table of ours keeps each agent's
  ID, the versions of its kind and library it carries, and when it was last brought up to date. `CALLING_AGENT_ID` goes.
- **Brought up to date by itself:** a job compares what each agent should carry with what it was last given, and updates the agent where they differ, saving a
  new version at the provider. A daily check reads each agent back and opens an app alert if it was edited at the provider.
- **Tried before it goes live** (suggestion 1, answer 13): in the environment it was changed in, the new version is saved at the provider without being made the
  live one. A test call on that version goes to a staff phone, with a saved test person, inside the calling hours, and is scored like any call. The live agent
  takes it only when somebody approves it, who sees how the same callers scored on it and on the live one (answer 15).

### Before each call

- **The details its kind asks for,** picked from this list (answers 6 to 8): first name and name, language, lead or client, their full address and the area's
  name, whether we serve it, the visit's day, time window and technician's first name, the date of their fit, the patch range they wear, when their service is
  due, their hair profile except skin and allergies, money (amount due, their last payment, what they bought; never a card or bank detail; the agent may say what is due and when they last paid, answer 14, and never a patch's price), staff notes, and
  their last 50 chat messages that are not from "system". Each kind sends only its own picks; a test fails a kind that names a detail not on the list.
- **The step's words still belong to the flow** (22 December 2026, answer 2): the script ops wrote for that step goes to the agent as this call's purpose.
- **A call to us from an unknown number** is treated as a new lead's.
- The checks before a call stay where they are, and run again as each call is claimed.

### After each call

- **Results read in the provider's nested shape,** each field by its name, converted to its type and checked against it: a value that does not fit is "not
  known", never guessed. Voicemail is read from `answered_by_voice_mail` as well as the end reason.
- **Kept on the call:** its kind and version, the transcript (as now), the short note, the result fields by key, the scorecard, the agent version and its cost as
  the provider reports it. No recording, as now.

### Every call scored, by the team that owns it (suggestion 2)

- **Each kind's scorecard** (set on the console) is filled by the provider for every answered call, as extra result fields: whether its facts were right,
  whether it asked for the booking, how it sounded, whether it kept to Hinglish, and whether it broke a rule (said a price, claimed a cure, claimed to be a
  person).
- **The reviewing team's queue:** each answered call shows to its kind's team with its score and transcript. A member of the team can agree, change the score
  and add a note; a call that broke a rule or scored low is at the top. What they change is kept beside the provider's score, never over it.
- **A weekly line per kind** in the app alerts: calls, average score, rules broken.

### What each kind of call achieves (suggestion 3)

- **A view per kind, by week:** calls placed, answered, outcomes, demos booked or visits moved where it books, average score, and cost.

### Booking on the call (answer 2)

- **The agent checks real windows and books** through a few narrow routes of ours that only the provider may call: open windows for the person's pincode, book
  the demo or move the visit. They run the same rules as booking from the site or the app, and the booking sends its usual WhatsApp confirmation. Each is tied
  to a call of ours still open, by the provider's call ID, and does nothing twice for the same call.
- **A person on request:** the agent passes the call to Care's number in working hours; outside them it says Care will call back, and Care get a task, as now.

### Calls made to us (answer 5)

- **The main line is forwarded to a number linked to the incoming agent.** The rest is written with the pull request that answers calls.
- **Kept like a placed call,** marked as made to us, on the person's Timeline, a new lead made where the number is new and they spoke, and a task for Care where
  they asked for a person or reported a problem with their patch.

## Not in scope

- A recording of any call.
- Cohort calls from Growth (22 December 2026 ticket, Not in scope).
- Switching calling on in production: that stays a pull request on the owner's go (`docs/runbook/calls.md`).
- An AI provider of our own: scoring and results are read by the calling provider, set up by us.

## Done when

- Ops add a new kind of call with two result fields and three details on staging, approve it, and its agent exists within the job's interval with those fields.
- A file added to the library, and a Words change published, each reach every agent that uses them without a release; nothing changes when nothing changed.
- With the provider's documented payloads as fixtures, an answered call of each kind is kept with its result fields typed and its scorecard; a wish not to be
  called adds a stop; a field that does not fit is "not known".
- A kind sends only its own picks of the person's details, never a card or bank detail, never skin and allergies; a test fails anything else.
- No price, script or library file is in the repository; the knowledge built from site content still passes the price check.
- No change is made live until somebody approves it, one that did worse says so first, and no client is ever called on a version not live.
- Each answered call shows in its team's queue with its score; a team member's change is kept beside the provider's score.
- On staging, to a staff phone: a demo booked on the call appears as a booked consultation with its WhatsApp confirmation, and the same booking asked twice
  makes one; a call to the test inbound number from a staff phone is answered and kept on that person's Timeline.
- `grep` finds the provider's name nowhere outside `src/providers/calling/`, `src/config/environments.ts` and the runbook.

## Questions asked

Each with a suggestion, all on 24 December 2026.

1. Which kinds of call come first? Options: 1. Demo booking, visit reminder, check after a fit, service due, calls to us (suggested); 2. Demo booking and calls
   to us only; 3. Something else. **Answer:** "Ok with your choices"
2. Does the agent book on the call? Options: 1. Yes, real windows, booked on the call (suggested); 2. No, it notes a preferred time and Care book; 3. Something
   else. **Answer:** "Ok with your choices"
3. What does a call find out? Options: 1. The fields its kind sets, the same on every flow (suggested); 2. Free questions per step, as now; 3. Something else.
   **Answer:** "The system should specify what fields it wants for each type of call"
4. Where is each kind's brief written? Options: 1. In the code, changed by pull request (suggested); 2. On the console, approved like a message; 3. Something
   else. **Answer:** "Option to add more types of calls and related fields (e.g. data required) from the ops console"
5. How do calls to the main line reach the agent? Options: 1. Forward the main line to a new number linked to the agent (suggested: the main line is also the
   WhatsApp number); 2. Move the number to the provider; 3. Something else. **Answer:** "Ok with your choices"
6. Which of the person's details may a call be told? Options: 1. Only what each kind needs, never address, hair profile, money, notes or chats (suggested); 2.
   Those too, picked per kind; 3. Something else. **Answer:** "Give address, hair porfile, money, notes, and chats context as well"
7. Which part of the hair profile, and which money? Options: 1. All of the hair profile except skin and allergies; amount due, last payment and what they bought,
   never card or bank details (suggested); 2. Something else. **Answer:** "Ok with your choices"
8. Which chats? Options: 1. The last 20 messages from the past 30 days (suggested); 2. A summary, which needs an AI provider of our own; 3. Something else.
   **Answer:** "chat - ~50 non-system chats"
9. May an agent say a price from the library? Options: 1. Background only (suggested); 2. When asked; 3. Something else. **Answer:** "Ok with your choices"
10. Kept for the pull request that answers calls.
11. Said back: each kind of call has its own agent, set up and approved on the console with its fields, the person's details it is told and its reviewing team;
    a private knowledge library on the console feeds every agent and syncs by itself; every call is scored and reviewed by its team, a change is scored on
    staging before production, and each kind has a weekly view; agents book on the call, and the main line is forwarded to the incoming agent. Is that right?
    **Answer:** "yes that's what has to be built"
12. Kept for the pull request that answers calls.
13. Where is a change tried first? Options: 1. On production, as a version saved but not live, with a scored call to a staff phone (suggested: a kind edited on
    production never reaches staging, whose database is its own); 2. On staging. **Answer:** "production"
14. May the agent tell someone how much they owe and when they last paid? Options: 1. Yes, never a patch's price (suggested); 2. No. **Answer:** "yes"

15. The screens drawn again, a person always approving a change, "Approve anyway" for one nobody tested, what "it worked" means for each kind, and a library file checked every 90 days: as suggested? **Answer:** "Ok with the redesign and your suggestions"

## Open

- Built: all but what is left of "Booking on the call" below and a caller written by hand, for which this ticket stays open. "Calls made to us" is built as
  `docs/decisions/0470-calls-to-us.md`, `docs/decisions/0471-what-a-call-to-us-comes-to.md` and `docs/decisions/0472-the-main-line-answered.md` say.
- The page Call rules in Settings, Calls is built, with the chat's words for a call that asked us to stop, or that booked or moved a visit.
- Left of "Calls made to us": the hour a caller asks to be rung at, on Care's task and on the board, drawn and approved first. That hour has to be there before a number is set. Then the owner's: a number for the assistant and one for Care, the forward of the main line, and switching calls on, in the order of
  `docs/runbook/calls.md`, "Having it answer the main line". The rules for booking and moving a visit join Call rules with "Booking on the call".
- "Booking on the call" is built, as `docs/decisions/0473-free-times-on-a-call.md`, `docs/decisions/0475-a-demo-booked-on-a-call.md`,
  `docs/decisions/0476-a-visit-moved-on-a-call.md` and `docs/decisions/0481-an-agent-books-and-moves.md` say, with Care's two tasks for whoever was told of a
  visit they do not have. The marks of a call are on the console: Dispatch, Visits, the Timeline, the call's drawer and Activity. Left of it: the proof on
  staging, to a staff phone; "Booking and moving" on Call rules, as drawn, whose last row has no options listed yet; and what a call's review says of a visit
  booked or moved on it.
- Every agent has the voice and settings of the owner's own, and the brand tone goes to every kind, as `docs/decisions/0480-every-call-as-the-owners-agent.md` says. An
  agent with no tools never says a visit is booked, and offers a call back. Left: both private files put in the library, before agents are switched on (`docs/runbook/calls.md`, "The agents").
- "Tried before it goes live" is built as `docs/decisions/0467-a-change-is-tried-first.md` says: a person always approves, tested or not, and is told first where a
  caller did worse or a rule was broken. A changed file of the library reaches calls at once, untried.
- No test call of a kind has been rung for real. One call proved how the provider's tools ask us, and its route is gone. The first, on staging, shows whether the provider takes a version that is not live, and answers with our reference.
- Revises answers of the 22 December 2026 ticket (`docs/planner/tickets/2026-12-22-ai-calls-in-flows.md`): the agents carry our knowledge and briefs, and a
  step's questions become its kind's fields.
- The hair profile, address, money, notes and chats go to the calling provider, whose retention is "ask support" and which has no way to delete one call.
  `test/node/architecture/hair-profile-readers.test.ts` changes to allow the context builder alone, under a new decision record that amends ADR 0441. Before
  production: agree retention and deletion on erasure with the provider, and add it to the privacy policy's list of third parties
  (`site/src/content/site/privacy-policy.ts`).
- The library's files are read into text by our code (Word and PDF); a file that cannot be read is refused on upload with the reason.
- Each change to the step's shape needs a new engine number for flow versions, so the release before reads them as ADR 0441 point 1 says.
- New console screens need the owner's approved drawing first (`.claude/rules/designs.md`).
- A version can be pinned per call (its documentation, read 24 December 2026). Not settled there, to prove on staging before production: the practical size of a call's
  details (50 chat messages and a hair profile may be long), whether its webhook and custom headers come on every delivery and for calls made to us, how long a
  booking route may take before the agent gives up, whether the call's ID reaches those routes, and whether the voice's stability can be set through the API.
- The provider signs nothing it sends: every route it calls checks our token and its published source addresses.
- Each kind's model is a setting, chosen on staging; the results and the scorecard name their model too, as one the provider offers may be withdrawn.
