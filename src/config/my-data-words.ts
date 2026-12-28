// How the readable copy of a client's data export (./my-data.ts) words what it stores as codes: each consent's purpose,
// and the codes that read badly spaced out. No design draws it; every word here is ours.

/** A consent's purpose, as the app's profile names it. */
export const PURPOSE_WORDS = {
  contact: "Contact about your booking",
  tryon_photo: "Your photograph, for a try-on",
  result_delivery: "Your try-on, sent on WhatsApp",
  photos_own_record: "Photographs taken for your visit record",
  photos_referral_cards: "Photographs on referral cards",
  photos_marketing: "Photographs in our marketing",
  whatsapp_visits: "WhatsApp about your visits",
  whatsapp_launches: "WhatsApp about launches",
} satisfies Readonly<Record<string, string>>;

/** How a run of our reminders or follow-ups ended. */
export const RUN_ENDS = {
  done: "Finished",
  nothing_sent: "Finished",
  care_task: "Passed to Mane Man Care",
  left: "Stopped",
  superseded: "Replaced by a newer one",
} satisfies Readonly<Record<string, string>>;

/** How a call of our assistant's stands. */
export const CALL_STATES = {
  due: "To be made",
  placing: "Being made",
  placed: "Being made",
  ended: "Made",
  dropped: "Not made",
} satisfies Readonly<Record<string, string>>;

export const CALL_ENDS = {
  done: "We spoke",
  asked_for_person: "You asked for a person",
  asked_not_to_be_called: "You asked us not to call",
  call_later: "You asked us to call later",
  wrong_number: "Wrong number",
  no_answer: "No answer",
  busy: "Busy",
  voicemail: "Voicemail",
  failed: "No result",
  hung_up: "You hung up",
} satisfies Readonly<Record<string, string>>;

export const CALL_REVIEWS = {
  agreed: "Agreed with its score",
  line: "Changed an answer",
  rules: "Changed the rules it broke",
  note: "Wrote a note",
} satisfies Readonly<Record<string, string>>;

/** What came of a call held until the number was checked. */
export const CALL_ASK_ENDS = {
  call: "To be called",
  dont_call: "Not called",
  proved: "You proved the number",
  passed: "Not called",
  let_go: "No longer needed",
} satisfies Readonly<Record<string, string>>;

/** What became of a message, or of a step of one of them that sent none. */
export const STEP_RESULTS = {
  waiting: "On its way",
  queued: "On its way",
  sent: "Sent",
  failed: "Not delivered",
  skipped: "Not sent",
  not_sent: "Not sent",
  nothing_came: "No answer",
  not_called: "Not called",
} satisfies Readonly<Record<string, string>>;

/** Stored codes that read badly spaced out; every other code reads as its words. */
export const CODE_WORDS = {
  client: "You",
  ops: "Our team",
  system: "Automatically",
  care_team: "Mane Man Care",
  // How a lead was contacted, and what came of it.
  met: "In person",
  spoke: "We spoke",
  later: "You asked us to call later",
  no_answer: "No answer",
  wrong: "Wrong number",
  whatsapp_stop: "A STOP reply on WhatsApp",
  on_call: "What you said on a call",
  told_staff: "You told our staff",
  message_link: "The link in a message",
  app_share_sheet: "Sharing from the app",
  referral_landing: "An invite's page",
  site_waitlist: "The site's waitlist",
  whatsapp: "WhatsApp",
  whatsapp_booking: "The booking form on WhatsApp",
  whatsapp_try_on: "The try-on form on WhatsApp",
  try_on: "Try-on",
  tryon_look_shared: "Your try-on look reached your WhatsApp",
  lapsed: "Paid after the slot's hold ran out",
  not_movable: "The visit had begun, or its technician or time had changed, so it could not be moved",
  // A visit's status, as the client knew it.
  scheduled: "Booked",
  dispatched: "Booked",
  in_progress: "Under way",
  terminated: "Closed without a visit",
  // A booking started and let go before it was booked: a slot the app held while they chose.
  released: "Not booked",
} satisfies Readonly<Record<string, string>>;
