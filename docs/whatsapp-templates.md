# The reminder's, the questions', the nudges', a cohort's and the Hindi WhatsApp templates

The five templates of [ADR 0359](decisions/0359-reminder-and-nudges.md) (the reminder and four nudges), submitted to
WhatsApp through MSG91 and approved by 3 December 2026; and the two a cohort is sent
([ADR 0367](decisions/0367-messaging-a-cohort.md)), approved on 7 December 2026; and the questions before a visit
([ADR 0385](decisions/0385-the-questions-before-a-visit.md)), approved on 8 December 2026; and the reminder that asks
those questions itself ([ADR 0395](decisions/0395-the-questions-once-booked.md)), approved in English and Hindi on
13 December 2026; and the batch of [ADR 0420](decisions/0420-the-demo-and-the-hair-patch.md)
([below](#the-batch-of-adr-0420)), approved in English and Hindi on 20 December 2026; and the four filed as utility
([below](#the-four-filed-as-utility)), on 30 December 2026. A template whose name is in `AWAITING_APPROVAL`
(`src/config/approved-templates.ts`) goes to no one through MSG91, nor does one whose row says `awaiting` ([Its rows](#its-rows)). Every other template we send is approved already;
`scripts/ops/whatsapp-templates.ts` prints them all.

## Submitting them

1. **The review link.** `GOOGLE_REVIEW_LINK` in `src/config/reviews.ts` holds the link Google Business Profile's Ask
   for reviews gives. `review_request_v1`'s button is that address; were it unset, the template would not be
   submitted.
2. **Submit:** `node --env-file=.env.msg91 scripts/ops/whatsapp-templates.ts --submit --origin https://maneman.in`
   sends each template MSG91 does not hold yet, with its category, buttons and the sample values below
   ([provisioning](provisioning.md), step 12a). Or submit them by hand in MSG91 (WhatsApp → Templates), as written
   below, language English (`en`).
3. **Check:** `--status` lists each one's state. Once one is `APPROVED`, a pull request takes it out of
   `AWAITING_APPROVAL` and, by a migration, marks its rows approved ([Its rows](#its-rows)); its messages start from the
   next pass. The four nudges too: the launch alert's consent covers
   them ([ADR 0359](decisions/0359-reminder-and-nudges.md)).

## New words from the console

New words that Growth give a flow's message are templates of their own, `<message>_w<version>_` and a random end, in no
list here or in the code ([ADR 0442](decisions/0442-new-wording-goes-to-whatsapp.md)). The Worker submits them and reads
WhatsApp's answers. Never submit one by hand, or delete one that is in use: clients would go back to the words before.

## Its rows

A send reads its template from the database, not from the code ([ADR 0435](decisions/0435-whatsapp-templates-in-the-database.md)).
So every pull request that adds a template, or takes one out of `AWAITING_APPROVAL` or into `HINDI_APPROVED`, has a
migration that does the same to `message_template_versions` and `message_template_texts`: a new text's rows, or
`UPDATE message_template_texts SET status = 'approved' WHERE name = '…'`, with `AND language = 'hi'` for its Hindi alone.
`test/worker/messages/template-rows.test.ts` fails while the two differ.

## The Hindi ones

The texts of `src/config/hindi-templates.ts`, sent to someone who chose Hindi from the menu
([ADR 0377](decisions/0377-messages-in-hindi.md)).

The owner read the first 26 and approved them on 8 December 2026, and WhatsApp approved them that day;
`visit_reminder_questions_v1` followed on 13 December 2026. `tryon_result_v1` went in through Meta's own API: its header
is a picture, whose sample MSG91's does not take. Words changed since go through the steps again.

1. **Read:** someone who reads Hindi reads every one, as `node scripts/ops/whatsapp-templates.ts --language hi` prints
   them. None is submitted before that.
2. **Submit:** first run `--status`, in English, which must show each template's state: if it does not, the script is
   misreading a template's languages, and would submit what WhatsApp holds already. Then
   `node --env-file=.env.msg91 scripts/ops/whatsapp-templates.ts --submit --language hi --origin
https://maneman.in`. Each goes under its English template's name, as that template's Hindi, in the category WhatsApp
   files the English under.
3. **Send:** `--status --language hi` lists each one's state. Once one is `APPROVED`, a pull request adds it to
   `HINDI_APPROVED` and, by a migration, marks its Hindi row approved ([Its rows](#its-rows)); until then it goes in English.

## The batch of ADR 0420

Seventeen next versions, each sent in place of the one before it since all were approved on 20 December 2026, and five
about the service of someone's own hair patch, approved the same day. `node scripts/ops/whatsapp-templates.ts` prints each with its
category, buttons and samples, and `--language hi` the seven that are in Hindi too.

| Next version                                                                                                           | Takes over from             | In Hindi |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------- | -------- |
| `tryon_result_v2`                                                                                                      | `tryon_result_v1`           | yes      |
| `consultation_booked_v2`                                                                                               | `consultation_booked_v1`    | yes      |
| `one_visit_booked_v5`                                                                                                  | `one_visit_booked_v3`       |          |
| `one_visit_booked_v6`                                                                                                  | `one_visit_booked_v4`       | yes      |
| `launch_alert_v2`                                                                                                      | `launch_alert_v1`           | yes      |
| `consultation_follow_up_v4`                                                                                            | `consultation_follow_up_v3` | yes      |
| `cohort_consultation_v2`                                                                                               | `cohort_consultation_v1`    |          |
| `no_show_missed_v3`                                                                                                    | `no_show_missed_v2`         | yes      |
| `no_show_waived_v3`                                                                                                    | `no_show_waived_v2`         | yes      |
| `no_show_charged_paid_v2`, `no_show_charged_fee_v2`, `no_show_charged_credit_v2`                                       | the same, `_v1`             |          |
| `no_show_waived_paid_v2`, `no_show_waived_refund_v2`, `no_show_waived_credit_back_v2`, `no_show_waived_credit_gone_v2` | the same, `_v1`             |          |
| `no_show_waived_credit_v3`                                                                                             | `no_show_waived_credit_v2`  |          |

`tryon_result_v2` and `consultation_booked_v2` have since been taken over, by two of [the four filed as
utility](#the-four-filed-as-utility).

The five: `own_patch_welcome_v1` and `own_patch_nudge_v1` (marketing), `own_patch_booked_v1`, `own_patch_reminder_v1` and
`own_patch_care_v1` (utility), in English alone. Who gets each is
[ADR 0425](decisions/0425-clients-who-wear-their-own-hair-patch.md)'s.

## The four filed as utility

WhatsApp files a template by what it says, and refuses many marketing ones, so four messages have a version with the
promotion taken out ([ADR 0276](decisions/0276-a-message-whatsapp-refuses.md), point 7). They went in through Meta's own
API and were approved as utility on 30 December 2026, the Hindi read by the owner first.

| Next version             | Takes over from                             | In Hindi | Header and button                     |
| ------------------------ | ------------------------------------------- | -------- | ------------------------------------- |
| `tryon_result_v3`        | `tryon_result_v2`, and so `tryon_result_v1` | yes      | The look above it, no button          |
| `consultation_booked_v3` | `consultation_booked_v2`, and so its `_v1`  | yes      | "Open the Mane Man app", as before    |
| `own_patch_care_v2`      | `own_patch_care_v1`                         |          | None; the guide's address in the text |
| `address_not_served_v4`  | `address_not_served_v3`                     | yes      | "Open the Mane Man app", as before    |

Before a text is submitted as utility, take out what offers, invites or thanks: "free", a link to book, "yet". Check
after its approval that WhatsApp still files it as utility: it may change that without a word.

## The next batch

It goes the same way:

1. Submit them as above, the Hindi once someone who reads Hindi has read it. One whose header is a picture, as
   `tryon_result_v3`'s is, goes in through Meta's own API.
2. Once one is `APPROVED`, in Hindi too where it has Hindi, a pull request takes its name out of `AWAITING_APPROVAL`, adds
   it to `HINDI_APPROVED` where it has Hindi, marks its rows approved by a migration ([Its rows](#its-rows)), and runs
   `npm run words`. From then on it is sent in place of every
   version before it (`inForce`, `src/config/template-versions.ts`).
3. With a launch alert, the same pull request changes the words the console shows before a launch
   (`apps/ops/src/content/areas.ts`), which a test holds to the message sent.

## The English ones

Each body's `{{n}}` is WhatsApp's own numbering. "Stop these messages" is a URL button to
`https://maneman.in/{{1}}`, sample `https://maneman.in/stop`; "Open the Mane Man app" a static URL button to
`https://app.maneman.in`. The reminder goes to every client but one who said no to WhatsApp about their visits, which
its stop button records. The four nudges go only to clients who agreed to hear of our launches (the waitlist's "Tell me when you
launch in my area"), and their stop button withdraws that alone, never a visit's messages.

## `consultation_soon_v1`: two hours before a demo

- **Category:** Utility. It is about a visit the client booked.
- **Body:**

  ```
  Hi {{1}}, see you soon.
  Your {{2}} with {{3}} is today, {{4}}, at home.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit; `{{2}}` the visit, demo (or "demo and fit");
  `{{3}}` "your technician"; `{{4}}` the arrival window, 4–4:30 pm.
- **Buttons:** Stop these messages.

## `visit_reminder_questions_v1`: the evening before a visit the questions are asked before, where any is left

It takes the place of `visit_reminder_v1` there, and of `hair_questions_v1` after it. Were WhatsApp to withdraw it, its
name back in `AWAITING_APPROVAL` brings those two back.

- **Category:** Utility. It is about a visit the client booked.
- **Body:**

  ```
  Hi {{1}}, see you tomorrow.
  Your {{2}} is {{3}}, {{4}}, with {{5}}. A few questions help your technician prepare.
  Need to move it? Open the Mane Man app.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit; `{{2}}` the visit, demo (or "demo and fit", "first
  fit"); `{{3}}` its day, Thu 24 Sep; `{{4}}` the arrival window, 11:30 am–12 pm; `{{5}}` "your technician".
- **Buttons:** Answer here, a quick reply; Open the Mane Man app; Stop these messages.

## `hair_questions_v1`: the evening before a demo, a demo and fit or a first fit

- **Category:** Utility. It prepares a visit the client booked.
- **Body:**

  ```
  Hi {{1}}, a few questions before tomorrow.
  Your answers help your technician prepare.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit.
- **Buttons:** Answer here, a quick reply; Open the Mane Man app.

## `fit_nudge_v1`: two days after a demo, no fit booked

- **Category:** Marketing. It asks the client to buy.
- **Body:**

  ```
  Hi {{1}}, ready for your new look?
  Book your first fit in the Mane Man app when it suits you.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit.
- **Buttons:** Open the Mane Man app; Stop these messages.

## `fit_last_nudge_v1`: a week after a demo, no fit booked

- **Category:** Marketing.
- **Body:**

  ```
  Hi {{1}}, your recommendation is still waiting.
  It's in the Mane Man app. Any question before you book your first fit, reply here.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit.
- **Buttons:** Open the Mane Man app; Stop these messages.

## `review_request_v1`: a week after a first fit

- **Category:** Marketing. WhatsApp files a request for a review as marketing.
- **Body:**

  ```
  Hi {{1}}, thank you for choosing Mane Man.
  If we've earned it, a short Google review helps others find us.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit.
- **Buttons:** "Leave a review", a static URL button to `GOOGLE_REVIEW_LINK`; Stop these messages.

## `referral_nudge_v1`: after the second service visit

- **Category:** Marketing.
- **Body:**

  ```
  Hi {{1}}, thank you for staying with us.
  Know someone who'd like the same? Invite them from the Mane Man app.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit.
- **Buttons:** Open the Mane Man app; Stop these messages.

## A cohort's templates ([ADR 0367](decisions/0367-messaging-a-cohort.md))

Growth sends one of these to a PostHog cohort's members who agreed to hear of our launches, or the first of them to
people who have not booked yet and agreed to the same ([ADR 0391](decisions/0391-cohorts-before-a-booking.md)); their
stop button withdraws that alone.

### `cohort_consultation_v1`: to book a free demo

- **Category:** Marketing.
- **Body:**

  ```
  Hi {{1}}, still thinking it over?
  A free consultation at home answers every question. Book a time that suits you below.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit.
- **Buttons:** "Book a consultation", a URL button to `https://maneman.in/{{1}}`, sample `https://maneman.in/book`;
  Stop these messages.

### `cohort_app_v1`: back to the app

- **Category:** Marketing.
- **Body:**

  ```
  Hi {{1}}, pick up where you left off.
  Everything's waiting in the Mane Man app.
  ```

- **Variables and samples:** `{{1}}` first name, Rohit.
- **Buttons:** Open the Mane Man app; Stop these messages.
