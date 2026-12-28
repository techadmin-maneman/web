// The numbers that are our own (docs/decisions/0471-what-a-call-to-us-comes-to.md): a call that shows one opens an alert, as
// the main line's forward is to be looked at.

import { CALL_NUMBER } from "@maneman/web-kit/whatsapp";
import type { Settings } from "../../config/settings.ts";
import type { CallRules } from "../../policy/call-rules.ts";

/** Whether a number is one of ours: the one our calls come from, our WhatsApp's, the line the site gives to call, or one ops set. */
export function ourNumbers(
  { calling, messaging }: Pick<Settings, "calling" | "messaging">,
  { care_number, line_number }: Partial<Pick<CallRules, "care_number" | "line_number">>,
): (number: string) => boolean {
  const whatsapp = messaging.msg91 && `+${messaging.msg91.integratedNumber}`;
  const ours = [calling?.fromNumber, whatsapp, `+${CALL_NUMBER}`, care_number, line_number];
  return (number) => ours.includes(number);
}
