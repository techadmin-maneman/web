/** Where a message's newest words stand as a whole, until WhatsApp has passed them in both languages. */
export const WORDING_STANDINGS = [
  "draft",
  "approved",
  "with_whatsapp",
  "not_received",
  "refused",
  "unreadable",
] as const;
export type WordingStanding = (typeof WORDING_STANDINGS)[number];
