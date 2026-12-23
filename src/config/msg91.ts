// What sending through MSG91 takes, as the settings read it: WhatsApp through its Business Platform
// (src/providers/messaging/msg91.ts), and login codes by SMS (src/providers/msg91-sms.ts).

import type { WhatsappFormSettings } from "./whatsapp-forms.ts";

export interface Msg91Settings {
  /** MSG91's API key, sent as the `authkey` header. */
  readonly authKey: string;
  /** The WhatsApp Business number MSG91 sends from, digits only with the country code: "919810000000". */
  readonly integratedNumber: string;
  /** The secret MSG91's webhook sends as its Authorization header (src/routes/hooks/msg91.ts); null, it is off. */
  readonly webhookToken: string | null;
  /**
   * The test phones whose messages production's webhook hands to staging, and staging's webhook token; null anywhere
   * else (src/http/staging-hand-off.ts).
   */
  readonly staging?: { readonly numbers: readonly string[]; readonly token: string } | null;
  /** The forms inside WhatsApp (src/routes/hooks/whatsapp-forms.ts); null while either of their secrets is missing. */
  readonly forms?: WhatsappFormSettings | null;
  /**
   * Whether the new words ops give a message go to WhatsApp once approved with us
   * (docs/decisions/0441-new-wording-goes-to-whatsapp.md); off, they are kept and wait.
   */
  readonly submitsWords?: boolean;
}

export interface Msg91SmsSettings {
  /** The same API key WhatsApp through MSG91 sends with. */
  readonly authKey: string;
  /** The ID MSG91 gave the login code's SMS template once DLT approved its text. */
  readonly templateId: string;
}

/** MSG91's own hosts, "whatsapp.phone91.com" today, where it keeps the files people send us (docs/decisions/0410-photos-in-the-chat.md). */
export const MSG91_FILE_HOSTS = /(^|\.)(phone91|msg91)\.com$/;
