# 0376. Booking inside WhatsApp

- Status: accepted, on the owner's approval of 7 December 2026
- Date: 2026-12-07
- Topic: Messages and the CRM
- Amends [0375](0375-the-whatsapp-menu.md): Book consultation opens a form inside WhatsApp; a ready-made message gets the
  form at once; a button's words count as a press only once the menu has been sent; and Care writing in a closed chat
  keeps it theirs
- Amends [0094](0094-where-a-consent-was-given.md): a consent given in the form is `whatsapp_booking`

## Context

The menu's Book consultation opened the site's page, which asked for the number WhatsApp had already proved and for a code
sent back to the same chat. The owner approved booking without leaving WhatsApp, in English or Hindi.

## Decision

1. **The form.** One of WhatsApp's own forms ("Flows"), opened by a button in the chat: the pincode; the visit, its day and
   time; the name and address; then all of it to check, and Book. Where we do not come yet it offers to tell them when we
   do. `scripts/lib/booking-form.ts` draws it and `src/config/whatsapp-forms.ts` has its words.
2. **It books as `/book` does,** through the same code: the same open times, limits and confirmation. It asks for no number
   and no code: the number is in the form's token, signed and good for a day, so nothing typed can name someone else's. The free consultation and the one visit are offered, as on the site.
3. **Nothing is kept until Book.** Each press sends everything filled in so far, so a form left half done leaves nothing
   behind. A time is checked at each step and held only when Book is pressed; one taken meanwhile says so.
4. **What it agrees to.** The line above Book is the site's own, or the same in Hindi. The terms' acceptance is kept as
   `site_booking`: its table is append-only and its check names the site's three places, and these are the site's words.
   Tell me when you are is its own agreement, under the words beside it, and accepts no terms.
5. **A number with a consultation already** is told so in the chat, as `/book` tells it: the form itself closes the same way
   either time.
6. **The lock.** WhatsApp encrypts every press with our public key and signs it with the Meta app's secret. The endpoint,
   `POST /api/hooks/whatsapp-forms`, answers nothing it cannot verify, and logs no number and nothing filled in. One number
   has one key, so staging and production hold the same private one.
7. **Without it, the link.** Where an environment has no form or no secrets, or WhatsApp will not send one, Book
   consultation sends the site's link, as before. A form that was published never changes, so new words need a new form.
8. **Ready-made messages.** An ad's link to WhatsApp can have "Hi, I’d like to book a consultation." ready to send, which
   skips the two menus: the person picks a language and gets the form. The site's own WhatsApp links keep their greeting,
   since on `/book` they are for people the form could not serve, who need a person.

## Consequences

- Where a visit was booked is `slot_holds.booked_from`, which gains `whatsapp`; a technician's job card says WhatsApp.
- An ad is credited with a booking in the form as with one made after a chat.
- A finished form comes back as a message of theirs, which is not filed: what it booked is done already.
- WhatsApp waits ten seconds for each answer, and stops a form whose answers are slow or often fail.
- The form is drawn by WhatsApp, in its own type and colours, so it is not our design system's.
