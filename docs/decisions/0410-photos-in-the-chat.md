# 0410. Photos in the chat

- Status: accepted, on the owner's approval of 14 December 2026
- Date: 2026-12-14
- Topic: Messages and the CRM
- Amends [0381](0381-a-photo-sent-in-the-chat.md): Care see the photo itself, and can send one

## Context

Care read that a photo came, never the photo (0381), so a client who sent a picture of a lifting hairline was asked to
describe it. And Care could not show a client anything. MSG91's webhook gives a file's address in `url`, and its log in
`content.attachment_url`, at `whatsapp.phone91.com`, which it keeps for 30 days, and its session messages take an image by a link to it.

## Decision

1. **A client's photo is copied as it comes.** The hook files the message with the line it always had, "Sent a photo" and
   the caption, keeps the photo's address beside it (`chat_photos`, migration 0283), answers MSG91, then copies the file
   into the client photos bucket under its chat: two of one report's, the rest left to the cron (point 2). Our MSG91 key never goes with that call: the address is the one the
   webhook gave, taken only over https and at MSG91's own hosts (`src/config/msg91.ts`), and followed over https alone. Nothing over 5 MB, WhatsApp's own limit, and nothing but a JPEG or a PNG by its bytes, is kept.
2. **One left, or that does not come, is asked for again** by the cron, after 5 minutes, 15, an hour, 6 hours, a day, 2
   and 4, then said to be lost. Until it is ours, and for good where it is lost, the message reads as it did.
3. **Care send one with a reply.** The console makes it small in the browser, which leaves out its place, device and
   time, and uploads it to the chat; the reply then names it, its words the caption, at most 1,024 characters as WhatsApp
   allows. It goes within the same 24 hours as any reply, and stands in the thread sent or failed. A photo goes with one
   reply only, taken before the send, so two presses never send it twice. Past 500 uploads in an India day, all of the
   staff's together, another is refused and ops are told once.
4. **WhatsApp reads it by a signed link** that lasts an hour, `GET /api/result/chat/{token}`, beneath the one path Access
   lets WhatsApp reach on staging. The link names the photo alone, and one forged, expired or erased answers 404.
5. **Seeing one is logged as seeing a client's photographs is** ([0031](0031-access-and-audit.md)), once a spell for each
   member of staff, and only staff who may read the chat can. One in the chat of a number with no record has nobody to be
   logged under, and is in the log of the call alone. The console fetches one as it comes into view, and never
   caches it.
6. **They go with the chat.** Erasing a client deletes the rows, then every file under each of their chats, so one still
   on its way finds no row and keeps no file. One no reply took within a day, and those of a stranger's chat deleted a
   year after it closed, go by the hourly job.

## Consequences

- What clients send has no limit a day: each photo is kept, at most 5 MB, and ops are told of a day the store grows by
  more than 2 GB. Only the cost is at risk.
- A data export says that a photo was sent, with its caption, not the photo.
- A video, a voice note or a document is still a line alone, as 0381 has it.
- Where MSG91 names an image and gives no address, or one that is not its own, the hook logs the fields' names and the
  host (`msg91_photo_without_address`), never what they hold.
- The bridge (Evolution) can send a photo and reads none: its messages carry the line alone.
- Tests: `test/worker/care/chat-photos.test.ts`, `test/worker/messages/messaging-msg91.test.ts`,
  `e2e/ops/chat-photos.e2e.ts`.
