// The printed care card's words, handed over at the fit: the aftercare in short lines, the first three sections on its
// front. A card in a drawer can't be corrected, so it names the policy version it was printed from;
// test/node/tooling/care-card.test.ts fails when the policy moves on and the card has not been made again.

import { createHash } from "node:crypto";
import { whatsapp } from "../../site/src/content/site/contact.ts";

export interface CareCardSection {
  readonly heading: string;
  readonly lines: readonly string[];
}

export const careCard = {
  title: "Caring for your hair patch",
  /** The Aftercare Policy it was made from (site/src/content/site/aftercare.ts). */
  policy: { number: "1.01", date: "13 December 2026" },
  policyName: "Aftercare Policy",
  link: "https://maneman.in/aftercare",
  scan: "Scan for the full policy",
  shownLink: "maneman.in/aftercare",
  guarantee: "The fit guarantee applies when this care is followed.",
  whatsapp: "WhatsApp",
  front: [
    {
      heading: "The first 48 hours",
      lines: [
        "Don’t wash it or get it wet.",
        "No gym, swimming, hot showers, steam or heavy sweating.",
        "Don’t scratch, pull or keep touching the hairline.",
      ],
    },
    {
      heading: "Washing",
      lines: [
        "In the first week, shampoo twice at most.",
        "Mix a little gentle, sulphate-free shampoo into 100\u00a0ml of water.",
        "Use cool or lukewarm water. Spread it gently; don’t scrub.",
        "Condition the ends only, then rinse everything out.",
      ],
    },
    {
      heading: "Drying and styling",
      lines: [
        "Pat it dry, then use a dryer on cool, brushing as you go.",
        "Check that it’s dry at the scalp, not only on top.",
        "Brush gently, from the ends to the roots.",
        "Keep serum, spray and conditioner off the roots and base.",
      ],
    },
  ],
  back: [
    {
      heading: "Sleep, gym and swimming",
      lines: [
        "Sleep with it dry, on a satin or silk pillowcase.",
        "Rinse out sweat after a workout, and rinse after every swim.",
        "Keep it out of strong heat and long hours of sun.",
      ],
    },
    {
      heading: "What not to do",
      lines: [
        "Don’t lift, re-glue, trim or colour it yourself.",
        "No barber or salon: message us, your technician will do it.",
      ],
    },
    {
      heading: "Service visits",
      lines: ["About once a month, or every two weeks if your scalp is oily.", "Book each one in the Mane Man app."],
    },
    {
      heading: "When to contact us",
      lines: [
        "At once if an edge lifts, hair sheds or your scalp itches.",
        "Redness, burning, swelling or a rash: see a doctor too.",
      ],
    },
  ],
} satisfies { front: readonly CareCardSection[]; back: readonly CareCardSection[]; [word: string]: unknown };

/** The mark of the words a card is printed from, kept beside the PDF: any other mark means the PDF is an old one. */
export const CARE_CARD_MARK = "design/print/care-card.sha256";
export const careCardMark = () =>
  createHash("sha256")
    .update(JSON.stringify([careCard, whatsapp.display]))
    .digest("hex");
