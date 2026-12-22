// The guide at /guides/wig-or-hair-patch: a wig against a hair patch.

import type { Guide } from "../guides.ts";

export const wigOrHairPatch: Guide = {
  slug: "wig-or-hair-patch",
  picture: {
    file: "guide-what-is-a-hair-system.jpg",
    alt: "A hair patch turned over: its fine base, lace at the front, the hair around it",
  },
  publish: true,
  published: "2026-12-22",
  updated: "2026-12-22",
  title: "Wig or hair patch",
  searchTitle: "Wig vs hair patch: the difference — Mane Man",
  description:
    "Wig or hair patch: what each covers, how each stays on, how each looks up close, and which suits the hair you have.",
  lead: "One covers your whole head. The other covers only what you’ve lost.",
  inShort: [
    "A wig covers the whole head and comes off at night.",
    "A hair patch covers only the area you’ve lost, and stays on for weeks.",
    "A hair patch is cut into your own hair; a wig hides it.",
    "A wig suits total hair loss. A hair patch suits most men’s.",
  ],
  sections: [
    {
      heading: "What each one is",
      paragraphs: [
        "A wig is a cap of hair that covers your whole head. You put it on in the morning and take it off at night.",
        "A hair patch is a fine base with real human hair tied into it, shaped to the area you’ve lost. It is bonded to your skin and cut into the hair you still have.",
      ],
      compare: {
        columns: ["Wig", "Hair patch"],
        rows: [
          { label: "Covers", cells: ["The whole head", "Only the area you’ve lost"] },
          { label: "Held by", cells: ["Tension or clips", "Tape and bond on the skin"] },
          { label: "Stays on at night", cells: [false, true] },
          { label: "Uses your own hair", cells: [false, true] },
          { label: "Upkeep", cells: ["Washed and styled off the head", "A service visit about once a month"] },
        ],
      },
    },
    {
      heading: "How each looks",
      paragraphs: [
        "A wig has to hide all of your own hair, so it needs bulk, and that shows at the temples and the nape.",
        "With a hair patch, the hair at your sides and back is your own. The front is lace, its knots bleached until they vanish. No one can tell at conversational distance.",
      ],
      picture: {
        file: "guide-fitted.jpg",
        alt: "A fitted hair patch from the side, blended into the client’s own hair",
        caption: "The sides are the client’s own; the top is the hair patch.",
      },
    },
    {
      heading: "How each feels",
      paragraphs: [
        "A wig can feel warm in an Indian summer, and it can shift in the wind or at the gym.",
        "A hair patch is lighter, and once bonded it doesn’t move. You shower, train and sleep in it.",
      ],
    },
    {
      heading: "Looking after each",
      paragraphs: [
        "A wig is washed and styled off your head, and you look after it yourself.",
        "A hair patch is washed like your own hair. About once a month, your technician lifts it, cleans it, bonds it again and refreshes the cut.",
      ],
      picture: {
        file: "guide-care.jpg",
        alt: "A paddle brush drawn gently through a hair patch",
        caption: "Brushed gently, from the ends towards the roots.",
      },
    },
    {
      heading: "Which suits you",
      paragraphs: [
        "Choose a wig if you’ve lost all of your hair, if the loss may be temporary, as with chemotherapy, or if you want something only now and then.",
        "Choose a hair patch if you still have hair at the sides and want to stop thinking about it between visits.",
      ],
    },
  ],
  questions: [
    {
      q: "Is a hair patch just a small wig?",
      a: "No. A wig sits over your hair and comes off at night. A hair patch is bonded to the skin, cut into your own hair, and stays on for weeks.",
    },
    {
      q: "Which lasts longer?",
      a: "A wig worn now and then can last longer, because it is worn less. A hair patch is worn day and night, and its base lasts four to eight months.",
    },
    {
      q: "Does Mane Man fit wigs?",
      a: "No, only hair patches. If a wig would suit you better, your technician will say so at the free demo.",
    },
  ],
};
