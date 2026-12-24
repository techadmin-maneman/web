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

/** The standings by how soon someone must see to them: what nobody gets as it is, what we are to approve, the rest. */
const PRESSING: readonly WordingStanding[] = [
  "refused",
  "unreadable",
  "not_received",
  "draft",
  "approved",
  "with_whatsapp",
];
/** The most pressing of several messages' standings; null where none has new words. */
export const mostPressing = (standings: readonly WordingStanding[]): WordingStanding | null =>
  PRESSING.find((standing) => standings.includes(standing)) ?? null;
