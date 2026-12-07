// The notices our forms inside WhatsApp record, in each language (docs/decisions/0376-booking-inside-whatsapp.md and
// docs/decisions/0379-the-try-on-inside-whatsapp.md). Their words are with every other notice's, in ./notices.ts.

import { LANDING_LINE, type NoticeVersion, type WaitlistNotices } from "./notices.ts";

/** What booking agrees to, what asking to be told does, and what sending a photo for a look does. */
export const WHATSAPP_FORM_NOTICES = {
  en: {
    booking: LANDING_LINE.version,
    waitlist: { contact: "whatsapp-waitlist-v1", launches: "whatsapp-waitlist-alert-v1" },
    look: { photo: "photo-v8", gate: "whatsapp-look-v1" },
  },
  hi: {
    booking: "booking-line-hi-v1",
    waitlist: { contact: "whatsapp-waitlist-hi-v1", launches: "whatsapp-waitlist-alert-hi-v1" },
    look: { photo: "whatsapp-photo-hi-v1", gate: "whatsapp-look-hi-v1" },
  },
} as const satisfies Readonly<
  Record<
    string,
    {
      readonly booking: NoticeVersion;
      readonly waitlist: WaitlistNotices;
      readonly look: Readonly<Record<"photo" | "gate", NoticeVersion>>;
    }
  >
>;
