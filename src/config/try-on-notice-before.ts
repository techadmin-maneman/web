// What the try-on's section of /notices said before, for the versions of its notices that recorded it (./notices.ts): a
// published version's words never change.

/**
 * The try-on's section of /notices as photo-v7 and gate-v7 showed it, written out: the section's rows changed with
 * gate-v8, and a published version's words never change.
 */
export const TRY_ON_ROWS_V7 = [
  "Used for: Making your look, which we send to the WhatsApp number you give and show here once it’s ready. If you book a visit, a small copy of your photo is kept in your Mane Man account as your before photo.",
  "Kept for: An hour, then deleted automatically. The small copy stays with your look for 14 days at most. If you book a visit in that time, we keep it until you ask us to delete it, and the look until the photos of your first fit are taken.",
  "Training: Never used to train any model.",
  "Shared with: YouCam (Perfect Corp), which makes the look and keeps its copy of your photo for 30 days, and WhatsApp, which delivers it.",
  "Marketing: None. No password and no account either.",
  "To withdraw: Message us and it is deleted the same day.",
];

/** The same, as photo-v8, gate-v8 and the try-on form inside WhatsApp showed it, before it told of a call (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md). */
export const TRY_ON_ROWS_V8 = [
  ...TRY_ON_ROWS_V7.slice(0, 3),
  "Shared with: YouCam (Perfect Corp), which makes the look and keeps its copy of your photo for 30 days; WhatsApp, which delivers it; and Meta and Google, as below.",
  "Marketing: Once your look reaches your WhatsApp, we tell Meta and Google, with your number hashed, so we can show you our ads. Your photo and your look are never shared with them. If you decline our cookies, your browser’s details are not sent. No password and no account.",
  "To withdraw: Message us and your photo is deleted the same day, and nothing more of yours goes to Meta or Google.",
];
