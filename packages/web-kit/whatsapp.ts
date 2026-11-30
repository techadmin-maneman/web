// WhatsApp, as every front end reaches it: the business's number, a chat with
// any number, and words to share with whoever the sender picks. The links are
// wa.me's, which open the app on a phone and WhatsApp Web at a desk. Beside it,
// the line the site gives to call.

/** The business's WhatsApp number, the one MSG91 sends from and takes replies on: digits with the country code, no "+". */
export const WHATSAPP_NUMBER = "919034572990";

/** A number as it is written for people: "+91 90345 72990". */
const displayed = (number: string): string => `+${number.slice(0, 2)} ${number.slice(2, 7)} ${number.slice(7)}`;

/** The business's number as it is written for people: "+91 90345 72990". */
export const WHATSAPP_DISPLAY = displayed(WHATSAPP_NUMBER);

/**
 * The line the site gives to call (ADR 0344): the business's own number today, written apart, so a change of the
 * WhatsApp number, as the banned-number runbook makes, never moves the line people call.
 */
export const CALL_NUMBER = "919034572990";

/** The line to call as it is written for people: "+91 90345 72990". */
export const CALL_DISPLAY = displayed(CALL_NUMBER);

/** A call to `number`, written any way ("+91 98100 04417"). */
export const callLink = (number: string): string => `tel:+${number.replace(/\D/g, "")}`;

/**
 * Ops' phone, which technicians call, from the Safety screen too, or WhatsApp. Today the business's own number, so its
 * WhatsApp arrives in the console's Care inbox; written apart, so a change of the business's WhatsApp number, as the
 * banned-number runbook makes, never moves the technicians' line to a number that may take no calls.
 */
export const OPS_NUMBER = "919034572990";

/** A chat with `number`, written any way ("+91 98100 04417"), with `text` ready to send if there is any. */
export function whatsappChat(number: string, text?: string): string {
  const chat = `https://wa.me/${number.replace(/\D/g, "")}`;
  return text === undefined ? chat : `${chat}?text=${encodeURIComponent(text)}`;
}

/** WhatsApp with `text` ready to send to whoever the sender picks there, as an invite or a result is shared. */
export function whatsappShare(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
