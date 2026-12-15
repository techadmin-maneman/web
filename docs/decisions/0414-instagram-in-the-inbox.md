# 0414. Instagram's messages are read and answered in Chats

- Status: accepted, on the owner's approval of the drawings on 14 December 2026
- Date: 2026-12-14
- Topic: Messages and the CRM
- Amends [0129](0129-the-care-inbox.md): a chat may be with an Instagram account, which has no number
- Amends [0410](0410-photos-in-the-chat.md): a photo sent on Instagram is copied too

## Context

People write to our Instagram account, maneman.official, and whoever held it answered there, out of the team's sight: no
reply-by time, no record, nobody else able to help. The owner ruled that Care read and answer them in the console, new
messages only, from the day it is linked; and as someone there gives no number, Care link the account to a client or save
it as someone new.

## Decision

1. **The cron reads them each minute** through Meta's Conversations API (`src/domain/care/instagram.ts`,
   `src/providers/instagram.ts`): one call gives the chats that moved last with their latest messages. Meta would also
   post each to a webhook, for which its app must be reviewed and kept subscribed; a minute's wait is inside Care's reply
   times, and what came while we were down is read after. Each run reads back to the last one that read everything, for up to
   twenty pages of chats or fifteen seconds, half of what the minute's jobs have; files up to fifty messages, the oldest
   first; and counts as whole (`instagram_reads.read_at`) once none is left. A message of ours to somebody who never wrote
   to us, as one sent to everyone who commented on a post, is in no chat and is passed over; their answer, however much
   later, opens the chat with it above, back to the day we were linked. Meta's marks for its pages are never kept: they go stale.
2. **Once each, and only new ones.** A message is filed by Instagram's own ID, under when it was sent, as a WhatsApp one
   is: the chat opens, waits on us, rings Care's phones and is closed the same way. Nothing sent before the first read is
   ever taken. One sent before a reply from the console and filed after it waits on us from then, as nobody had seen it.
3. **The chat is kept under "instagram:" and the account's ID**, where one on WhatsApp has its number, so whatever texts,
   calls or matches a number passes it by (`src/lib/instagram-account.ts`). It is named by the account.
4. **Care answer there**, within Instagram's 24 hours and its 1,000 bytes, in words alone. An answer given in Instagram's
   own app is filed as ours, "In Instagram", and takes the chat off those waiting on us. A reply whose sending was never
   answered, there or on WhatsApp, says that it may not have gone; on Instagram it stands as sent once it is read back,
   by its words and within five minutes of its time.
5. **Linked or saved by Care**, beside the chat: to a client we have, or as someone new under the number they give, a lead
   from Instagram since they first wrote; a number we know is the client who has it. Both are audited. Until then no city
   is known, so only staff who reach everywhere see it. One linked to the wrong client is unlinked by any of those staff, on
   the owner's word of 15 December 2026: the chat goes back to having no client, and the record it was on stays as it is.
   Activity names whom a chat was linked to or taken off, whoever it is with since. Saved under a number that is a client's
   already, the console says whose; a name given with no proof of the number makes way for one that has it.
6. **The Page's own token**, `INSTAGRAM_PAGE_TOKEN`, reads and sends this account's messages and nothing else of ours.
   Without it nothing is read and no answer goes. Staging reads the same account, so it takes the accounts
   `INSTAGRAM_TEST_ACCOUNTS` names and nobody else's.
7. **Ops are told** when ten reads in a row fall short, refused by Meta or with more still to file (`instagram_unread`). A message that cannot be filed holds up
   none after it: the job fails, which is told as any job's failure is, and each run tries it again.
8. **The photo goes with the chat, and the chat with the client**, as on WhatsApp: an erasure empties the words, the account
   and its name, and a chat that is nobody's is deleted a year after it closed, or after it was unlinked, with its archive file.

## Consequences

- What Instagram will not give in words reads as a line: "Shared a post", "Mentioned us in their story", "Sent something
  only Instagram can show".
- No after-hours answer goes there, and no STOP is read: our automatic messages go on WhatsApp alone.
- Meta gives the latest 20 messages of a chat: of more than that between two reads, as after a gap, the earlier are not
  read. Of several photos in one message the first is kept: the line says how many came, and beneath the photo that the
  others are on Instagram.
- A gap longer than one run can read, by Meta's speed some 150 to 500 chats, is not read to its end; ops are told, and the
  runbook says how to go on.
- What Meta gives in a shape we cannot read is counted in the log (`instagram_not_understood`), never guessed at.
- The CRM has no value for Instagram, so such a lead reads "WhatsApp" there with a note that says which.
- Tests: `test/worker/care/instagram.test.ts`, `test/worker/care/instagram-gaps.test.ts`, `e2e/ops/instagram.e2e.ts`.
