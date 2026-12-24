# 0442. A message's new words go to WhatsApp, and the old ones out until it passes them

- Status: accepted
- Date: 2026-12-23
- Topic: Messages and the CRM
- Amends [0126](0126-the-words-page.md): a WhatsApp message a flow sends gets its new words here, in English and in
  Hindi, and the Words page lists no message but the after-hours reply
- Amends [0128](0128-messages-with-the-words-set.md): new words reach clients through MSG91 once WhatsApp has passed
  them, where they never did, and no send reads the Words page's
- Amends [0435](0435-whatsapp-templates-in-the-database.md): a send reads the words ops gave and WhatsApp passed before
  the template's rows, a promotional text with no stop button is refused by its own category, and the bridge sends the
  code's text alone
- Amends [0276](0276-a-message-whatsapp-refuses.md): a message refused because WhatsApp no longer has its new words is
  sent again, once, in the words before, and is not a task for Care

## Context

Growth are to change what the flows' messages say, in both languages, without a release. MSG91 sends only templates
WhatsApp has approved, by name, and an approval takes minutes or days, may be refused, may file a message as
promotional, and may be taken back later. A client must never get words WhatsApp has not passed, nor one language new
and the other old.

## Decision

1. **New words are a version of their own.** `message_wordings` holds a message's new words, numbered, and
   `message_wording_texts` each language of them, with who gave it and where WhatsApp stands on it. They begin as the
   words going out. An edit names the revision it was made on, so one made on words since changed is refused.
2. **One approval of ours covers both languages.** A message with no Hindi cannot be approved, and nothing goes to
   WhatsApp before the approval. The approval gives the version a name of its own at WhatsApp, `<message>_w<version>_`
   and a random end, kept before anything is sent: staging and production may share a number, and a name that could be
   guessed might find the other's template and take its answer. Words that name a time a flow in force does not send
   them at are not approved, nor gone back to ([0444](0444-ops-change-the-flows.md), point 13).
3. **Each language is submitted once.** It is claimed first. Where MSG91's answer is lost it is not sent again: the
   check finds it by its name, and one not found within an hour is told as never received, to be approved again under a
   new name: that approval begins the next version, of the same words. So is one MSG91 took and has not listed once in a day. A refused key or a busy MSG91 gives the claim back,
   and the job tries again. After an answer that cannot be read, the rest wait for the next run, not claimed.
4. **A job reads WhatsApp's answers every 15 minutes,** in one request, and only while a text waits or is in force.
   Its calls come out of the cron run's own limit, and it submits nothing where it could not read the list. An answer asked for before the one kept changes nothing; nor does a status we do not know, or a pass that does not
   say how WhatsApp files the text, and both are logged (`message_words_unclear`). A text it has listed before and has
   left out for a day ends as a deleted one does.
5. **The newest version with both languages passed is in force,** worked out at each read: so both change over
   together, and both go back together to the words before should WhatsApp pause, disable, delete or re-file one.
6. **A refusal, and words WhatsApp files as promotional where we asked for utility, end that version.** The old words
   go on, and the reason is kept; the other language's answer is still read. Words cannot be changed while WhatsApp has
   them, but may be given up at any time (point 11); once refused, a save starts the next version from them, even of the same words. Words approved and sent in
   neither language may be changed, which takes the approval back: they are approved again, under another name.
   A save that brings both languages back to the words going out, or takes out a first Hindi text and leaves the English
   as it goes out, lets the new words go, and every version that ended with them. Nothing is deleted: the rows say what
   clients once got, and no version's number is given twice.
7. **What may be changed:** the words, held to the Words page's checks against the words going out, with no web or email
   address, UPI ID or phone number typed in that those do not have, and no Hindi in the English nor English sentence in
   the Hindi; and the label of a button that opens an address, held to the same. The checks read the words with unseen
   characters taken out and every kind of dash and space made the plain one, so none hides a word or a number. The stop
   button and a reply button stay as they are: the law needs the one, and the chat reads the other by its label. Only a
   message a flow sends has new words; a flow locked whole, and a step locked, keep theirs (ADR 0437), in every flow
   that sends the same message.
8. **A send falls back as before.** Where the words cannot be read, ask for what the message does not have, or promote
   with no stop button, the message goes in the code's text and ops are told once. Where WhatsApp refuses it because it
   no longer has the new words, those words end and the message goes once more in the ones before, unless its reader was
   erased meanwhile. Only its codes say so (132001, 132015, 132016): a sentence with none may be about our account. Where
   it says so only in its report after, the message is queued again for that, unless it was delivered or sent over a day
   ago. A refusal for anything else, or no answer, changes no words and sends nothing twice.
9. **Submitting is a setting of the environment,** `MESSAGE_WORDS_SUBMITTED`: on in production, off on staging and
   on a laptop. Where it is off an approval is kept and nothing is sent to WhatsApp;
   reading the answers does not depend on it. Staging may share production's number, so it does not start with the
   setting on unless `MESSAGE_WORDS_STAGING_ALLOWED` is on too.
10. **The words are in tables of their own,** which the release before this one does not read: after going back to it,
    messages go in the words it knows.
11. **Ops can let words go themselves.** New words can be given up whatever WhatsApp has done with them, and those going
    out left for the version before, which is passed already, so at once and without asking WhatsApp. Words let go never
    go out again, whatever it answers later. Going back holds until ops approve others: newer words approved or with
    WhatsApp go too, or they would take over once passed. A draft stays, and so do words WhatsApp refused, as neither
    goes out by itself. New words whose rows cannot be read are told as unreadable, and are given up before the message
    has others.
12. **A test goes to one of the team,** in the words going out as they were read, with made-up details, to the mobile on
    a staff record and nowhere else: the console names the person, never a number. A client's mobile is refused as it is
    saved and again as a test goes, as whoever holds it may have become a client since. Only the audit log keeps a test,
    without the number: it is in no chat and in no count. One WhatsApp never answered may have gone, so it is told and
    kept as not confirmed. Staging's list of handsets holds for it.
13. **The messages leave the Words page.** It keeps the after-hours reply alone, which no flow sends: it answers in an
    open chat, so WhatsApp approves no text of it and new words go from the next reply. What the page once set for the
    others stays in `word_versions` as the record, and no send reads it: MSG91 never did, and the bridge now sends the
    code's text. Growth's cohort messages and the answer to STOP, which are in no flow either, change with a release:
    what was set for them there never reached a client through MSG91.
14. **A flow is not published while a message in it has new words that are not going out,** a draft and a refusal
    included ([0444](0444-ops-change-the-flows.md), point 3): what ops read as they publish is what clients get. Giving
    the words up lets it go. A step whose own words may not go out for another reason too is told of once, by its new
    words. The version in force goes on sending meanwhile.

## Consequences

- The console changes the words in the message's drawer, on its flow's page; the API is `/api/message-words`. The page
  shows the new words once they go out, and the old until then, with where the new ones stand.
- A message's Hindi goes to whoever chose Hindi, before the demo and after it
  ([0377](0377-messages-in-hindi.md), amended with this).
- Should MSG91's list ever leave out a template WhatsApp still has, its words go back to the ones before after a day,
  and are given and approved again to return.
- A message sent again keeps what it did the first time: a confirmation does not ask for the building and the questions
  twice.
- One more statement in the read each message sent makes, in the same batch.
- A job more in the cron, which asks MSG91 nothing while no message has new words.
- Tests: `test/worker/messages/wordings.test.ts`, `test/worker/messages/wordings-at-whatsapp.test.ts`,
  `test/worker/messages/wordings-sent.test.ts`, `test/worker/messages/wordings-gone.test.ts`,
  `test/worker/messages/wordings-let-go.test.ts`, `test/node/policy/word-checks.test.ts`,
  `test/node/policy/message-refusals.test.ts`, `test/worker/messages/template-payload.test.ts`,
  `test/worker/messages/msg91-templates.test.ts`, `test/worker/messages/flow-messages.test.ts`,
  `test/worker/messages/message-words-routes.test.ts`, `test/worker/messages/step-tests.test.ts`,
  `test/dom/ops-message-drawer.test.ts`, `e2e/ops/flow-words.e2e.ts`.
