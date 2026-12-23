// The aftercare policy the terms' guarantee and wear clauses point to (docs/open-points-settled.md, item 189). Version
// 1.01 says "hair patch" (docs/decisions/0387-hair-patch.md). Version 1.02 says what the care guides and the printed
// care card (scripts/build/care-card-words.ts) say of the first 48 hours, washing, oily scalps and when to see a doctor.

import type { LegalPage } from "./legal.ts";

export const aftercarePolicy: LegalPage = {
  publish: true,
  approved: true,
  title: "Aftercare Policy",
  version: { number: "1.02", date: "23 December 2026" },
  intro: [
    "This aftercare policy sets out how to look after your hair patch between visits. It forms part of our Terms and Conditions, available at https://maneman.in/terms (“Terms”). The fitting guarantee under the Terms does not apply where the fit of the hair patch is affected because this policy was not followed.",
  ],
  sections: [
    {
      heading: "The first 48 hours",
      blocks: [
        {
          text: "Keep the hair patch and your scalp dry for 48 hours after it is bonded, as your technician tells you: no washing, swimming, steam or sauna, and no heavy sweating, such as a workout.",
        },
        { text: "Do not brush hard at the hairline, or pull at the edges, while the adhesive sets." },
      ],
    },
    {
      heading: "Every day",
      blocks: [
        {
          text: "Wash and style the hair patch like your own hair, gently, with the products your technician recommends, and pat it dry rather than rubbing it.",
        },
        { text: "In the first week, shampoo it twice at most." },
        {
          text: "Brush gently with a wide-tooth comb or a paddle brush, from the ends towards the roots, holding the hair near the base.",
        },
        {
          text: "Keep heat low: a hair dryer on a cool or warm setting, and no straightener or curling iron near the base.",
        },
        { text: "Sleep with the hair patch dry, on a smooth pillowcase." },
      ],
    },
    {
      heading: "Water, sun and products",
      blocks: [
        {
          text: "After a swim in chlorinated or sea water, rinse the hair patch in fresh water as soon as you can: both shorten the life of the base.",
        },
        {
          text: "Keep oil-based and alcohol-based products, such as hair oils and some sprays, away from the base and the hairline: they weaken the adhesive.",
        },
        { text: "Ask your technician before using any product they have not recommended." },
      ],
    },
    {
      heading: "What not to do",
      blocks: [
        { text: "Do not remove, lift, re-glue or re-tape the hair patch yourself, or trim or thin it yourself." },
        {
          text: "Do not let a barber or salon cut, colour, perm or remove the hair patch. Message us, and your technician will do it.",
        },
        { text: "Do not colour or bleach the hair patch." },
      ],
    },
    {
      heading: "Service visits",
      blocks: [
        {
          text: "The hair patch needs a service visit about once a month, or every two weeks if your scalp is oily: your technician lifts it, cleans the base and your scalp, bonds it again and refreshes the cut. Book each visit in the Mane Man app.",
        },
      ],
    },
    {
      heading: "When to contact us",
      blocks: [
        {
          text: "Message us at once if the hair patch lifts or loosens, or if your scalp itches, reddens, blisters or is sore. Stop using any product you think may have caused it.",
        },
        { text: "For redness, burning, swelling or a rash, message us, and see a doctor too." },
      ],
    },
  ],
};
