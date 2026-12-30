// The WhatsApp texts we send, by template name: the bridge has no approved templates, so the texts live here.
// {{1}}, {{2}}, … are the params, in order.

import { MESSAGE_KINDS, type MessageKind } from "./message-kinds.ts";
import type { MessagePurpose } from "../policy/consents.ts";
import { isOneOf } from "../lib/one-of.ts";

export const TEMPLATES = {
  // The try-on's look, to the number that claimed it: {{1}} the first name, {{2}} where to book a consultation.
  tryon_result_v1:
    "Hi {{1}}, here's your new look.\nIt's an illustration. See the real thing at a free consultation: {{2}}",
  // The login code, {{1}}.
  login_code_v1: "{{1}} is your Mane Man code. It expires in 10 minutes. Don't share it with anyone.",
  // A visit's params: {{1}} first name, {{2}} visit, {{3}} day ("Thu 24 Sep"), {{4}} arrival ("11:30 am–12 pm"),
  // {{5}} technician, {{6}} amount ("Rs. 2,000"), {{7}} reference, {{8}} refund to, {{9}} minutes waited, {{10}} back.
  consultation_booked_v1:
    "Hi {{1}}, you're booked.\nYour free consultation is {{3}}, {{4}}, at home. To change it, open the Mane Man app.",
  // The consultation and fit in one visit, booked from the site with nothing paid.
  one_visit_booked_v3:
    "Hi {{1}}, you're booked.\nYour consultation and fit is {{3}}, {{4}}, at home. Choose your hair patch with your technician, and pay only once you're fitted.",
  // The same, where the client approves and pays for the fit in the app before it starts (ADR 0358).
  one_visit_booked_v4:
    "Hi {{1}}, you're booked.\nYour consultation and fit is {{3}}, {{4}}, at home. Choose your hair patch with your technician, then approve and pay in the Mane Man app before it's fitted.",
  visit_booked_v1:
    "Hi {{1}}, you're booked.\nYour {{2}} is {{3}}, {{4}}, with {{5}}. We've received {{6}} (ref {{7}}). Your receipt will be in the app shortly.",
  visit_booked_credit_v1:
    "Hi {{1}}, you're booked.\nYour {{2}} is {{3}}, {{4}}, with {{5}}, covered by one of your free service visits.",
  // A paid visit ops booked while online payment is off: {{6}} is paid by UPI at the visit.
  visit_booked_at_visit_v1:
    "Hi {{1}}, you're booked.\nYour {{2}} is {{3}}, {{4}}, with {{5}}. Pay {{6}} by UPI to Mane Man at the visit.",
  // The receipt once ops have recorded a UPI payment: {{6}} for the visit {{2}}, under reference {{7}}.
  upi_received_v1:
    "Hi {{1}}, thank you: payment received.\n{{6}} by UPI for your {{2}} (ref {{7}}). It's in the Mane Man app.",
  // A custom order ops recorded paid by hand (docs/decisions/0427-free-and-hand-recorded-custom-orders.md): {{6}} for the
  // order numbered {{2}}, under reference {{7}}.
  custom_order_paid_v1:
    "Hi {{1}}, thank you: payment received.\n{{6}} for your custom hair patch, order {{2}} (ref {{7}}).",
  // A custom order refunded in full, through Razorpay or by hand: {{6}} to {{8}}, for the order numbered {{2}}.
  custom_order_refunded_v1:
    "Hi {{1}}, your refund is on its way.\nWe've refunded {{6}} to your {{8}} for order {{2}}, your custom hair patch.",
  // A payment link ops made (docs/decisions/0300-payment-links-on-whatsapp.md): {{2}} the amount, {{3}} what it pays
  // for, {{4}} until when, {{5}} our address for it, which the approved template draws as its button.
  payment_link_v1: "Hi {{1}}, here's your payment link.\n{{2}} for your {{3}}. Pay by {{4}}: {{5}}",
  // An advance link (docs/decisions/0432-an-advance-on-the-fit.md), as a payment link's: {{3}} the fit it goes towards.
  advance_link_v1:
    "Hi {{1}}, here's your advance link.\n{{2}} towards your {{3}}, refundable in full until the fit. Pay by {{4}}: {{5}}",
  // The receipt for a one visit paid by its link once the client is fitted: {{2}} the hair system.
  link_paid_v1:
    "Hi {{1}}, thank you: payment received.\n{{6}} for your {{2}} (ref {{7}}). Welcome to Mane Man. Your receipt will be in the app shortly.",
  // A fit paid for in the app and not fitted, given back: {{6}} for the hair system {{2}}, to {{8}}.
  fit_refunded_v1:
    "Hi {{1}}, your refund is on its way.\nWe've refunded {{6}} for your {{2}} to your {{8}} (5 to 7 working days).",
  // A visit a discount code made free: booked with nothing to pay.
  visit_booked_code_v1:
    "Hi {{1}}, you're booked.\nYour {{2}} is {{3}}, {{4}}, with {{5}}. Your discount code covers it: nothing to pay.",
  // A consultation and fit in one visit a discount code made free, once the client is fitted.
  visit_fitted_code_v4: "Hi {{1}}, your visit is done.\nYour discount code covers your hair patch: nothing to pay.",
  visit_reminder_v1:
    "Hi {{1}}, see you tomorrow.\nYour {{2}} is {{3}}, {{4}}, with {{5}}. Need to move it? Open the Mane Man app.",
  // In its place before a visit the questions are asked before, while any is left (src/domain/visits/hair-questions.ts).
  visit_reminder_questions_v1:
    "Hi {{1}}, see you tomorrow.\nYour {{2}} is {{3}}, {{4}}, with {{5}}. A few questions help your technician prepare.\nNeed to move it? Open the Mane Man app.",
  visit_moved_v1:
    "Hi {{1}}, your booking has moved.\nYour {{2}} is now {{3}}, {{4}}, with {{5}}. See it in the Mane Man app.",
  // A move to another day ops ask the client to confirm (ADR 0115): {{3}} the visit's day now, {{4}} and {{5}} the day
  // and window proposed, {{6}} the technician there.
  move_proposed_v1:
    "Hi {{1}}, we need to move a booking.\nYour {{2}} on {{3}}: could you do {{4}}, {{5}}, with {{6}} instead? Accept it, or pick another time, in the Mane Man app.",
  // At the technician's check-in, which is also the no-show's evidence.
  technician_arrived_v1: "Hi {{1}}, {{5}} is at your door for your visit.",
  // The technician's word from the job card (src/domain/messages/technician-updates.ts), with a visit's params:
  // {{5}} the technician, {{9}} the minutes.
  technician_on_the_way_v1: "Hi {{1}}, {{5}} is on the way, about {{9}} minutes.",
  technician_at_gate_v1: "Hi {{1}}, {{5}} is at your gate.",
  technician_running_late_v1: "Hi {{1}}, {{5}} is running about {{9}} minutes late. Sorry for the wait.",
  // Ops' ruling on a visit the client was not home for: {{6}} what is kept, {{10}} what goes back. Never ops' reason.
  no_show_missed_v2:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you.",
  no_show_charged_paid_v1:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. We've kept the {{6}} you paid as the missed-visit charge. If you were home, dispute it in the Mane Man app.",
  no_show_charged_fee_v1:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. We've kept {{6}} as the missed-visit charge and refunded {{10}} to your {{8}} (5 to 7 working days). If you were home, dispute it in the Mane Man app.",
  no_show_charged_credit_v1:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. The free service visit it used counts as the missed-visit charge. If you were home, dispute it in the Mane Man app.",
  no_show_waived_v2:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge.",
  no_show_waived_paid_v1:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge. Message us about the {{6}} you paid.",
  no_show_waived_credit_v2:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge. Reply here about the free service visit it used.",
  no_show_waived_refund_v1:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge: we've refunded {{6}} to your {{8}} (5 to 7 working days).",
  no_show_waived_credit_back_v1:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge, and your free service visit is back.",
  // A credit given back to a grant that has since expired or been clawed back does not come back; ops are told.
  no_show_waived_credit_gone_v1:
    "Hi {{1}}, we missed you.\n{{5}} waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge, but the free service visit it used has expired, so we can't return it.",
  // Ops' ruling on a client's dispute of a no-show charge: refunded, credit back or gone, or upheld. Never ops' reason.
  no_show_dispute_refunded_v1:
    "Hi {{1}}, we've reviewed your dispute.\nAbout your {{2}} on {{3}}: we've refunded {{6}} to your {{8}} (5 to 7 working days).",
  no_show_dispute_credit_back_v1:
    "Hi {{1}}, we've reviewed your dispute.\nAbout your {{2}} on {{3}}: your free service visit is back.",
  no_show_dispute_credit_gone_v1:
    "Hi {{1}}, we've reviewed your dispute.\nAbout your {{2}} on {{3}}: the charge shouldn't stand, but the free service visit it used has expired, so we can't return it.",
  no_show_dispute_upheld_v1:
    "Hi {{1}}, we've reviewed your dispute.\nAbout your {{2}} on {{3}}: the charge stands. Message us if you'd like to know why.",
  // Due in a few days with nothing booked: {{2}} "service visit" or "replacement", {{3}} the due day.
  // The same reminder sent once its day has passed unsent: an outage, or consent given since.
  next_visit_overdue_v1:
    "Hi {{1}}, time to book your next visit.\nYour {{2}} was due on {{3}}. Book it in the Mane Man app.",
  next_visit_due_v1:
    "Hi {{1}}, time to book your next visit.\nYour {{2}} is due on {{3}}. Book it in the Mane Man app.",
  visit_cancelled_v2: "Hi {{1}}, your booking is cancelled.\nYour {{2}} on {{3}} is no longer booked.",
  // A visit ops cancelled after its time had passed with nobody arriving: ours to put right, with nothing to pay.
  visit_missed_by_us_v1:
    "Hi {{1}}, we're sorry we missed you.\nWe couldn't make your {{2}} on {{3}}, so it's cancelled with nothing to pay. We'll message you to book a new time.",
  visit_cancelled_credit_v1:
    "Hi {{1}}, your booking is cancelled.\nThat's your {{2}} on {{3}}. Your free service visit is back.",
  // Cancelled too late, so the credit is spent, as the cancel sheet warned.
  visit_cancelled_credit_lost_v2:
    "Hi {{1}}, your booking is cancelled.\nThat's your {{2}} on {{3}}. Cancelled late, it uses its free service visit.",
  // Cancelled in time, but the credit's grant has since expired or been withdrawn.
  visit_cancelled_credit_gone_v1:
    "Hi {{1}}, your booking is cancelled.\nThat's your {{2}} on {{3}}. The free service visit it used has expired, so we can't return it.",
  // To someone on a pincode's waitlist, {{2}} the area ops named, else "pincode 400050"; only one who asked for the
  // launch alert is promised it.
  waitlist_listed_v1: "Hi {{1}}, you're on our list for {{2}}. We don't cover it yet.",
  waitlist_listed_alert_v1:
    "Hi {{1}}, you're on our list for {{2}}. We'll WhatsApp you as soon as we start coming there.",
  // A pincode launched, to those on its waitlist who asked to be told: {{2}} the area ops named, else its city,
  // {{3}} where to book.
  launch_alert_v1: "Hi {{1}}, Mane Man now comes to {{2}}. Book your free consultation: {{3}}",
  // To a referrer once the friend is fitted: {{2}} friend's name, {{3}} referrer's visits, {{4}} expiry, {{5}} friend's.
  friend_fitted_v2:
    "Hi {{1}}, {{2}} has joined Mane Man. Thank you for sending them our way.\nYou each get {{3}} free to use by {{4}}. They're in the app.",
  friend_fitted_each_v1:
    "Hi {{1}}, {{2}} has joined Mane Man. Thank you for sending them our way.\nYou get {{3}} free to use by {{4}}, and {{2}} gets {{5}}. They're in the app.",
  friend_fitted_yours_v1:
    "Hi {{1}}, {{2}} has joined Mane Man. Thank you for sending them our way.\nYou get {{3}} free to use by {{4}}. They're in the app.",
  friend_fitted_thanks_v1: "Hi {{1}}, {{2}} has joined Mane Man. Thank you for sending them our way.",
  // To the friend once credited ({{2}} visits, {{3}} expiry); in a rejection to the referrer, {{2}} is the friend.
  friend_credited_v2:
    "Hi {{1}}, welcome to Mane Man.\nYour invite gives you {{2}} free, to use by {{3}}. They're in the app.",
  referral_rejected_referrer_v1:
    "Hi {{1}}, about your invite to {{2}}.\nWe couldn't add free service visits for it. Message us if you'd like to know why.",
  referral_rejected_friend_v1:
    "Hi {{1}}, we couldn't add free service visits from your invite. Message us if you'd like to know why.",
  // A month, then a week, before free service visits run out: {{2}} how many end that day, {{3}} their last day.
  credits_expiring_v2:
    "Hi {{1}}, you have {{2}} to book by {{3}}.\nA visit booked by then is covered, even on a later date.",
  visit_cancelled_refund_v1:
    "Hi {{1}}, your booking is cancelled.\nThat's your {{2}} on {{3}}. We've refunded {{6}} to your {{8}} (5 to 7 working days).",
  // A booking given back, with a visit's params: one paid after its hold lapsed, or a move whose visit had begun.
  booking_refunded_v3:
    "Hi {{1}}, your booking didn't go through.\nWe've refunded {{6}} for your {{2}} on {{3}} to your {{8}} (5 to 7 working days).",
  booking_not_made_v3: "Hi {{1}}, your booking didn't go through.\nYour {{2}} on {{3}} isn't booked.",
  // The same, for a booking a free service visit was to pay for, which the client still has.
  booking_not_made_credit_v3:
    "Hi {{1}}, your booking didn't go through.\nYour {{2}} on {{3}} isn't booked, and your free service visit is still yours.",
  // The same, for a booking that moved a visit, which stays as it was: {{3}} is the day it was to move to.
  move_refunded_v1:
    "Hi {{1}}, your booking hasn't changed.\nWe couldn't move your {{2}} to {{3}}, so it stays as booked. We've refunded {{6}} to your {{8}} (5 to 7 working days).",
  move_not_made_v1:
    "Hi {{1}}, your booking hasn't changed.\nWe couldn't move your {{2}} to {{3}}, so it stays as booked.",
  // To a number our site's booking form was just sent for, as the page tells it too
  // (src/domain/booking/site-notices.ts): {{1}} the first name, and for a consultation still to happen {{2}} the visit, {{3}}
  // its day and {{4}} its window.
  consultation_exists_v2:
    "Hi {{1}}, you're already booked, so we haven't booked again.\nYour {{2}} is {{3}}, {{4}}. See or move it in the Mane Man app.",
  book_in_app_v4:
    "Hi {{1}}, your booking request on our site wasn't taken.\nThis number has a Mane Man account, so its visits are booked in the Mane Man app.",
  address_on_account_v1:
    "Hi {{1}}, we'll come to the address on your account, not the one typed on our site.\nTo change it, open the Mane Man app.",
  // {{2}} the pincode of the address on the account.
  address_not_served_v3:
    "Hi {{1}}, nothing was booked on our site.\nWe don't come to pincode {{2}}, your address on file, yet. If you've moved, change your address in the Mane Man app.",
  // Ops' decision on a client's request to delete their account. {{2}} is ops' reason, which they write knowing the
  // client reads it.
  deletion_rejected_v1:
    "Hi {{1}}, we haven't deleted your Mane Man account.\nOur reason: {{2}} Message us if you disagree.",
  // What follows a visit (src/domain/visits/follow-ups.ts). {{2}} the care guide's address. The first lines name no
  // hair system: a lock screen shows them.
  consultation_follow_up_v3:
    "Hi {{1}}, your consultation is done.\nYour technician's recommendation is in the Mane Man app. Any question, reply here.",
  fit_aftercare_v4: "Hi {{1}}, your visit is done.\nYour aftercare guide: {{2}}\nAny question, reply here.",
  first_check_in_v1:
    "Hi {{1}}, how are you finding it so far?\nIf anything feels off, reply here and we'll put it right.",
  second_check_in_v3:
    "Hi {{1}}, how is everything a few weeks on?\nIf anything feels off, reply here and we'll put it right.",
  // A lot the client wears was recalled: what happens, and that it's free. Care calls each client too.
  recall_notice_v2:
    "Hi {{1}}, we're recalling a batch we supplied, and yours is one of them.\nWe'll replace your hair patch free, at a time that suits you. Book it in the Mane Man app, or reply here and we'll arrange it.",
  // A concern the client raised about their data, acknowledged as it arrives; the terms promise it within 48 hours.
  concern_received_v1:
    "Hi {{1}}, we've received your concern.\nWe'll reply in the Mane Man app, under Profile, within 30 days.",
  // Ops' answer to a concern the client raised about their data. The answer itself is in the app, under Profile.
  concern_answered_v1: "Hi {{1}}, we've answered your concern.\nRead our reply in the Mane Man app, under Profile.",
  // Sent once the erasure is done, to the number it has just blanked.
  deletion_done_v1:
    "Hi {{1}}, as you asked, we've deleted your Mane Man account.\nYour invoices are kept for eight years, as the law requires.",
  // Two hours before a consultation, with a visit's params.
  consultation_soon_v1: "Hi {{1}}, see you soon.\nYour {{2}} with {{5}} is today, {{4}}, at home.",
  // The questions the evening before a visit, until its reminder asks them (src/domain/visits/hair-questions.ts).
  hair_questions_v1:
    "Hi {{1}}, a few questions before tomorrow.\nYour answers help your technician prepare. Send them in the Mane Man app.",
  // The nudges (src/domain/visits/nudges.ts). The first lines name no hair system: a lock screen shows them.
  fit_nudge_v1: "Hi {{1}}, ready for your new look?\nBook your first fit in the Mane Man app when it suits you.",
  fit_last_nudge_v1:
    "Hi {{1}}, your recommendation is still waiting.\nIt's in the Mane Man app. Any question before you book your first fit, reply here.",
  // {{2}} our Google Business Profile's link that opens a review (src/config/reviews.ts).
  review_request_v1:
    "Hi {{1}}, thank you for choosing Mane Man.\nIf we've earned it, a short Google review helps others find us: {{2}}",
  referral_nudge_v1:
    "Hi {{1}}, thank you for staying with us.\nKnow someone who'd like the same? Invite them from the Mane Man app.",
  // What Growth may send a cohort (COHORT_TEMPLATES below): to book a consultation, {{2}} the booking page, and back
  // to the app. The first lines name no hair system, as the nudges' do.
  cohort_consultation_v1:
    "Hi {{1}}, still thinking it over?\nA free consultation at home answers every question. Book a time that suits you: {{2}}",
  cohort_app_v1: "Hi {{1}}, pick up where you left off.\nEverything's waiting in the Mane Man app.",
  // The line a reminder or alert ends with, {{1}} the link that stops them (STOP_LINKS below).
  stop_link_v1: "Stop these messages: {{1}}",
  // The line every message that sends the client to the app ends with, {{1}} the app's address (sendsToApp below).
  app_link_v1: "Open the app: {{1}}",
  // The answer to a STOP reply, once it has withdrawn something.
  messages_stopped_v1: "Done, {{1}}. We'll only message you here about payments and refunds.",
  // The answer to a message sent outside Customer Care's hours (src/domain/care/after-hours.ts): {{1}} when Care open,
  // {{2}} when the message is answered by.
  // {{1}} when Care are back: "9 am tomorrow", or "9 am" to a message written after midnight.
  care_after_hours_v1: "Thank you for your message.\nWe're back at {{1}} and will reply by {{2}}.",
  // The next versions (NEXT_VERSION, ./template-versions.ts), each with the params of the one it takes over from.
  tryon_result_v2: "Hi {{1}}, here's your new look.\nIt's an illustration. See the real thing at a free demo: {{2}}",
  consultation_booked_v2:
    "Hi {{1}}, you're booked.\nYour free demo is {{3}}, {{4}}, at home. To change it, open the Mane Man app.",
  one_visit_booked_v5:
    "Hi {{1}}, you're booked.\nYour demo and fit is {{3}}, {{4}}, at home. Choose your hair patch with your technician, and pay only once you're fitted.",
  one_visit_booked_v6:
    "Hi {{1}}, you're booked.\nYour demo and fit is {{3}}, {{4}}, at home. Choose your hair patch with your technician, then approve and pay in the Mane Man app before it's fitted.",
  launch_alert_v2: "Hi {{1}}, Mane Man now comes to {{2}}. Book your free demo: {{3}}",
  consultation_follow_up_v4:
    "Hi {{1}}, your demo is done.\nYour technician's recommendation is in the Mane Man app. Any question, reply here.",
  cohort_consultation_v2:
    "Hi {{1}}, still thinking it over?\nA free demo at home answers every question. Book a time that suits you: {{2}}",
  no_show_missed_v3:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you.",
  no_show_charged_paid_v2:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. We've kept the {{6}} you paid as the missed-visit charge. If you were home, dispute it in the Mane Man app.",
  no_show_charged_fee_v2:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. We've kept {{6}} as the missed-visit charge and refunded {{10}} to your {{8}} (5 to 7 working days). If you were home, dispute it in the Mane Man app.",
  no_show_charged_credit_v2:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. The free service visit it used counts as the missed-visit charge. If you were home, dispute it in the Mane Man app.",
  no_show_waived_v3:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge.",
  no_show_waived_paid_v2:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge. Message us about the {{6}} you paid.",
  no_show_waived_credit_v3:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge. Reply here about the free service visit it used.",
  no_show_waived_refund_v2:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge: we've refunded {{6}} to your {{8}} (5 to 7 working days).",
  no_show_waived_credit_back_v2:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge, and your free service visit is back.",
  no_show_waived_credit_gone_v2:
    "Hi {{1}}, we missed you.\nYour technician waited {{9}} minutes for your {{2}} on {{3}} but couldn't reach you. There's no charge, but the free service visit it used has expired, so we can't return it.",
  // To someone who wears a hair patch we did not supply, about its service at home. No message says a price, and the
  // first lines name no hair patch. The welcome and the nudge: {{2}} where to book.
  own_patch_welcome_v1:
    "Hi {{1}}, welcome to Mane Man.\nWe service the hair patch you already wear, at your home. Book a time that suits you: {{2}}",
  own_patch_nudge_v1:
    "Hi {{1}}, still thinking it over?\nWe can service your own hair patch at your home. Book a time that suits you: {{2}}",
  // The booking and the evening before, with a visit's params.
  own_patch_booked_v1:
    "Hi {{1}}, you're booked.\nThe service of your own hair patch is {{3}}, {{4}}, with {{5}}, at home. To change it, open the Mane Man app.",
  own_patch_reminder_v1:
    "Hi {{1}}, see you tomorrow.\nThe service of your own hair patch is {{3}}, {{4}}, with {{5}}. Need to move it? Open the Mane Man app.",
  // Three hours after it: {{2}} the care guide's address.
  own_patch_care_v1:
    "Hi {{1}}, thank you for having us today.\nHow to look after your hair patch: {{2}}\nAny question, reply here.",
  // The next versions WhatsApp files as utility: they ask for nothing and offer nothing (ADR 0276, point 7).
  tryon_result_v3: "Hi {{1}}, the look you asked for is ready.\nIt's an illustration made from your photo.",
  consultation_booked_v3:
    "Hi {{1}}, you're booked.\nYour demo is {{3}}, {{4}}, at home. To change it, open the Mane Man app.",
  own_patch_care_v2:
    "Hi {{1}}, your visit is done.\nHow to look after your hair patch: {{2}}\nAny question, reply here.",
  address_not_served_v4:
    "Hi {{1}}, your booking wasn't made.\nPincode {{2}}, your address on file, isn't in our service area. If you've moved, change your address in the Mane Man app.",
} as const satisfies Readonly<Record<string, string>>;

/** A template's name: a misspelt one is a type error, never a message that does not go. */
export type TemplateName = keyof typeof TEMPLATES;

/** The ID of a message ops wrote, which a flow's step names it by: no template of the code's begins so. */
export type OwnMessageId = `own_${string}`;

/** A message whose words ops may give: one of the code's, or one they wrote. */
export type WordedMessage = TemplateName | OwnMessageId;

/** The templates Growth may send a cohort's members, each under the launch alert's consent (`cohort_message`). */
export const COHORT_TEMPLATES = ["cohort_consultation_v1", "cohort_app_v1"] as const satisfies readonly TemplateName[];
export type CohortTemplate = (typeof COHORT_TEMPLATES)[number];

/** Those of them for people who have not booked yet, who have no app to go back to. */
export const LEAD_TEMPLATES = ["cohort_consultation_v1"] as const satisfies readonly CohortTemplate[];
export type LeadTemplate = (typeof LEAD_TEMPLATES)[number];

/** Each cohort template as the console and a client's data export name it. */
export const COHORT_TEMPLATE_NAMES: Readonly<Record<CohortTemplate, string>> = {
  cohort_consultation_v1: "Book a free demo",
  cohort_app_v1: "Back to the app",
};

/** The text, in the words given for it if any, with its params filled in; null for one with no text or a missing param. */
export function renderMessage(name: WordedMessage, params: readonly string[], wording?: string): string | null {
  const template = wording ?? (isKnownTemplate(name) ? TEMPLATES[name] : null);
  if (template === null) return null;

  const positions = [...template.matchAll(PARAM)].map((match) => Number(match[1]));
  if (positions.some((position) => params[position - 1] === undefined)) return null;
  return template.replace(PARAM, (_match, position: string) => params[Number(position) - 1] ?? "");
}

const PARAM = /\{\{(\d+)\}\}/g;

/** Whether a message sends the client to the app, "the Mane Man app" or "in the app", and so ends with its address. */
export const sendsToApp = (name: WordedMessage): boolean =>
  isKnownTemplate(name) && name !== "app_link_v1" && /\bthe (?:Mane Man )?app\b/.test(TEMPLATES[name]);

/** What a message's text may end with: the app's address, and the link that stops it. */
export interface TextExtras {
  readonly stopLink?: string | undefined;
  readonly appLink?: string | undefined;
}

/**
 * The text, then the app's address where it sends the client there, and the line that stops it where the message
 * carries a stop link.
 */
export function renderWithStopLink(
  name: WordedMessage,
  params: readonly string[],
  { stopLink, appLink }: TextExtras = {},
): string | null {
  const text = renderMessage(name, params);
  if (text === null) return null;
  const app = appLink === undefined || !sendsToApp(name) ? "" : `\n${renderMessage("app_link_v1", [appLink]) ?? ""}`;
  const stop = stopLink === undefined ? "" : `\n\n${renderMessage("stop_link_v1", [stopLink]) ?? ""}`;
  return `${text}${app}${stop}`;
}

/**
 * The messages that end with a link to stop them, and the consent the link withdraws: the reminders and the launch
 * alert, sent on a schedule rather than in answer to anything the person just did. A STOP reply stops every kind
 * sent under either consent.
 */
export const STOP_LINKS: Readonly<Partial<Record<MessageKind, MessagePurpose>>> = {
  visit_reminder: "whatsapp_visits",
  next_service_reminder: "whatsapp_visits",
  credits_expiring: "whatsapp_visits",
  launch_alert: "whatsapp_launches",
  consultation_soon: "whatsapp_visits",
  // The nudges ask more of the client than a visit's messages: they go under the launch alert's consent, so stopping
  // them stops no visit's message (docs/decisions/0359-reminder-and-nudges.md).
  fit_nudge: "whatsapp_launches",
  fit_last_nudge: "whatsapp_launches",
  review_request: "whatsapp_launches",
  referral_nudge: "whatsapp_launches",
  own_patch_welcome: "whatsapp_launches",
  own_patch_nudge: "whatsapp_launches",
  // A cohort's message asks as a nudge does, under the same consent.
  cohort_message: "whatsapp_launches",
};

/** The consent a kind's stop link withdraws, or null for a kind that carries none. */
export function stopLinkPurpose(kind: string): MessagePurpose | null {
  return STOP_LINKS[kind as MessageKind] ?? null;
}

/** A count of service visits as the texts write it: "1 service visit", "3 service visits". */
export const serviceVisits = (count: number): string =>
  count === 1 ? "1 service visit" : `${String(count)} service visits`;

export function isKnownTemplate(name: string): name is TemplateName {
  return name in TEMPLATES;
}

/** The template the try-on result is sent with, in every environment. */
export const RESULT_TEMPLATE: TemplateName = "tryon_result_v1";

/**
 * Whether a kind of queued message answers the person whose own action produced it, or is automatic: a scheduled
 * job, or a message to someone other than the one who acted. On staging an answering kind reaches any number; an
 * automatic kind still checks `onAllowlist` (src/config/settings.ts). Production's allowlist is empty.
 */
type MessageClass = "answering" | "automatic";

/**
 * Every kind, classed once. `reschedule_confirmation` and `visit_moved` render the same template
 * (`visit_moved_v1`) but differ here: the first is the client's own move, the second ops' on the dispatch board.
 */
export const MESSAGE_CLASSES: Readonly<Record<MessageKind, MessageClass>> = {
  tryon_result: "answering", // the result of the try-on the person just claimed
  consultation_confirmation: "answering", // the booking they just made
  payment_receipt: "answering",
  nothing_to_pay: "automatic", // the technician's close of a one visit, not the client's own action
  link_paid: "answering", // the client's own payment
  fit_refunded: "automatic", // the technician's close of a visit that fitted nothing
  upi_received: "automatic", // ops recorded the client's UPI payment, in the console
  custom_order_paid: "automatic", // ops recorded the client's payment, in the console
  custom_order_refunded: "automatic", // ops refunded the order, in the console
  payment_link: "automatic", // a link ops made, in the console or at the visit's close
  advance_link: "automatic", // an advance link ops or a technician sent
  reschedule_confirmation: "answering", // the client's own move
  cancel_confirmation: "answering", // the client's own cancel
  visit_cancelled: "automatic", // ops cancelled it, in the console
  waitlist_confirmation: "answering", // their own place on the list, just joined
  visit_reminder: "automatic", // the day-before cron
  visit_moved: "automatic", // ops moved it, on the dispatch board
  move_proposed: "automatic", // ops ask, on the dispatch board
  arrival_notice: "automatic", // the technician's own action, not the client's
  technician_update: "automatic", // the same, from the job card
  no_show_decided: "automatic", // ops ruled on it
  no_show_dispute_ruled: "automatic", // ops ruled on the client's dispute
  booking_refunded: "automatic", // a booking given back by itself
  next_service_reminder: "automatic", // scheduled
  friend_fitted: "automatic", // to the referrer, for the friend's action
  friend_credited: "automatic", // to the friend, for the job ops closed
  referral_rejected: "automatic", // ops' ruling
  credits_expiring: "automatic", // scheduled
  launch_alert: "automatic", // scheduled, to someone who asked earlier
  consultation_exists: "answering", // the site's booking form, just sent for this number
  book_in_app: "answering",
  address_on_account: "answering",
  address_not_served: "answering",
  deletion_rejected: "automatic", // ops' ruling
  concern_received: "answering", // their own concern, acknowledged
  concern_answered: "answering", // the answer to their own concern
  recall_notice: "automatic", // ops' recall
  consultation_follow_up: "automatic",
  fit_aftercare: "automatic",
  first_check_in: "automatic",
  second_check_in: "automatic",
  messages_stopped: "answering", // their own STOP reply
  consultation_soon: "automatic", // scheduled
  hair_questions: "automatic", // scheduled
  fit_nudge: "automatic", // scheduled
  fit_last_nudge: "automatic", // scheduled
  review_request: "automatic", // scheduled
  referral_nudge: "automatic", // scheduled
  own_patch_welcome: "automatic", // staff or a technician marked them
  own_patch_nudge: "automatic", // scheduled
  own_patch_care: "automatic", // scheduled
  cohort_message: "automatic", // Growth's send to a cohort, not the client's own action
  flow_message: "automatic", // a flow's, in its own time
};

/** A kind's class, defaulting to automatic for one this table does not name, so an unsure case is never open. */
export function messageClass(kind: string): MessageClass {
  return isOneOf(MESSAGE_KINDS, kind) ? MESSAGE_CLASSES[kind] : "automatic";
}
