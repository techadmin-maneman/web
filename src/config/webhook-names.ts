// Each webhook's name as ops know it in its provider's dashboard, for the alerts about one (./alert-words.ts).

export const WEBHOOK_NAMES = {
  razorpay: "Razorpay",
  msg91: "MSG91 WhatsApp",
  evolution: "Evolution",
  frappe: "Frappe HR",
  calls: "AI calls",
  whatsapp_forms: "WhatsApp forms",
};

export type Webhook = keyof typeof WEBHOOK_NAMES;
