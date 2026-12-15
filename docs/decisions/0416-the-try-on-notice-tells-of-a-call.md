# 0416. The try-on's notice tells of a call

- Status: accepted, on the owner's approval of the words on 15 December 2026
- Date: 2026-12-15
- Topic: Privacy and accounts
- Amends [0362](0362-tryon-look-shared.md): the gate's current notice is `gate-v9`
- Amends [0413](0413-leads-for-growth.md), point 6: a lead's STOP on WhatsApp is their ask not to be contacted

## Context

Whoever tries a look on is a lead, whom Growth call as any other. The try-on's section of /notices tells who the photograph
reaches and that we may show them our ads.

## Decision

1. **The section gains one row**, before how to withdraw: "Calls and messages: We may call or message you about your look and
   a visit. Tell us to stop, or reply STOP, and we will."
2. **The lines keep their words and take new versions**: `gate-v9` and `photo-v9` on the site; `whatsapp-look-v2`,
   `whatsapp-photo-hi-v2` and `whatsapp-look-hi-v2` inside WhatsApp, whose published forms show the line alone and link to the
   section, so they do not change. Each records the section as it now stands.
3. **The versions before keep the words they were shown**, written out in `src/config/try-on-notice-before.ts`.
4. **All that held of `gate-v8` holds of `gate-v9`**: a look told to Meta and Google (`AD_SHARING_GATE_NOTICES`), a client's
   try-on kept (`KEEPING_NOTICES`).
5. **A lead's STOP ends the calls too, as the row says.** It ended our messages and the first call alone: a follow-up, the
   day to try them again and the call about a patch still came up. A STOP on WhatsApp, or the stop link in a message about
   a visit, is now an ask not to be contacted (`askedNotSql`), kept apart from what staff note
   (`person_attribution.calls_stopped_at`, `src/domain/leads/stopped.ts`), until they agree again as staff's is taken back.
   Growth's lists read it for as long as they are a lead, whatever is booked: the follow-up, the day to try again, the
   patch's call, a first fit to book, a consultation asked for, the cohorts to call.
6. **What we call a client about, it does not hide** (`askedNotAsClientSql`). While a fit, a one visit or a service of
   theirs is on the books, was done or came to nothing, or a hair patch is paid for and being made, Care are told of it as
   of anyone's: a low rating, a fit not signed off or left partly done, a piece that arrived, a message not delivered. Most
   STOPs answer a visit's reminder. From somebody fitted it is to our messages alone. Staff's own note has no such end.
7. **The app's switch is for messages.** Turned off or on there, our messages stop or start, and calls are as they were.

## Consequences

- In the minutes between the API's deploy and the site's, a look sent from the form inside WhatsApp records the new version
  while /notices still lacks the row. That is accepted; the site's own try-on is refused then.
- Only the version in force is recorded, as at every change of a notice: a page open from before it is refused its photo or
  its number, as any send that fails is, until it is loaded again.
- Tests: `test/worker/privacy/notices.test.ts`, `test/worker/leads/lead-stops.test.ts`, `e2e/try-flow.e2e.ts`.
