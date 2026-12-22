// The guide at /guides/hair-patch-or-transplant: a hair patch against a transplant.

import type { Guide } from "../guides.ts";

export const hairPatchOrTransplant: Guide = {
  slug: "hair-patch-or-transplant",
  picture: {
    file: "step-first-fit.jpg",
    alt: "Rishabh, our co-founder, smiling after the fit",
  },
  publish: true,
  published: "2026-10-11",
  updated: "2026-12-22",
  title: "Hair patch or hair transplant",
  searchTitle: "Hair patch vs hair transplant — Mane Man",
  description: "Hair patch or transplant: what each involves, how soon you see a result, and who each suits.",
  lead: "Two ways back to a full head of hair. Here’s how they differ.",
  inShort: [
    "A transplant is surgery: it moves hair you still have, and shows in 9 to 12\u00a0months.",
    "A hair patch is bonded, not implanted, and shows the same day.",
    "A transplant needs enough hair to move. A hair patch doesn’t.",
    "A hair patch needs upkeep for as long as you wear it.",
  ],
  sections: [
    {
      heading: "What each one is",
      paragraphs: [
        "A transplant moves hair you still have, usually from the back of your head, to where it has thinned. A surgeon does it under local anaesthetic, and the moved hair grows in over the months that follow.",
        "A hair patch is 100% real human hair on a fine base, shaped to your scalp and bonded over the area you’ve lost. Nothing is cut or moved.",
      ],
      compare: {
        columns: ["Transplant", "Hair patch"],
        rows: [
          { label: "No surgery", cells: [false, true] },
          { label: "Visible result", cells: ["9–12\u00a0months", "The same day"] },
          { label: "Covers advanced loss", cells: [false, true] },
          { label: "Reversible", cells: [false, true] },
          { label: "Upkeep", cells: ["Loss carries on; repeats are common", "A service visit about once a month"] },
        ],
      },
    },
    {
      heading: "When you see it",
      paragraphs: [
        "After a transplant, the moved hair usually sheds in the first weeks, then grows back slowly. Most men see the result in nine to twelve months.",
        "A hair patch shows the day it’s fitted. You agree the hairline, the colour and the density first, so there is nothing to wait for and little to guess.",
      ],
      picture: {
        file: "guide-fitted.jpg",
        alt: "A fitted hair patch from the side, blended into the client’s own hair",
        caption: "A hair patch on the day it was fitted.",
      },
    },
    {
      heading: "How full it can look",
      paragraphs: [
        "A transplant can only share out the hair you have. If the back and sides are thin, or the bare area is large, there may not be enough to cover it, and a surgeon should tell you so.",
        "A hair patch brings its own hair, so advanced loss is no bar. The limit is taste: we match the density to your sides, because more than that looks false.",
      ],
      picture: {
        file: "step-consultation.jpg",
        alt: "A tape measure held across a man’s thinning crown",
        caption: "How much has gone decides what a transplant can do.",
      },
    },
    {
      heading: "What the day is like",
      paragraphs: [
        "A transplant takes most of a day in a clinic. The hair is taken from the back of your head, a few strands at a time, and set into tiny cuts where you need it. You go home the same day, and the scalp is tender and scabbed while it heals.",
        "A hair patch is fitted at your home in one sitting. Your technician trims the hair beneath the base, bonds the hair patch to your skin, cuts it into your own hair and styles it. You can go out that evening.",
      ],
    },
    {
      heading: "What it asks of you",
      paragraphs: [
        "A transplant asks for a day of surgery, time to heal, and patience. The hair you didn’t move can go on thinning, so many men take medication, or have a second operation.",
        "A hair patch asks for a visit about once a month, for as long as you wear it. The base wears in four to eight months, and is then renewed.",
      ],
    },
    {
      heading: "What can go wrong",
      paragraphs: [
        "A transplant carries the risks of any small operation, such as infection, scarring and numbness, and a result can be patchy. Choose a qualified surgeon, and ask who will hold the instruments.",
        "With a hair patch, the commonest trouble is an edge that lifts, which a visit puts right. Some skin reacts to tape or bond: if yours itches or reddens, tell us at once.",
      ],
    },
    {
      heading: "How your loss changes the answer",
      paragraphs: [
        "Early loss, at the temples or in a small area at the crown, is where a transplant does best, once the loss has settled. While you’re still losing hair, a surgeon may ask you to wait.",
        "In the middle stages, either can work. It comes down to how much good hair you have at the back, and whether you mind surgery.",
        "In the late stages, with hair only at the sides and back, there is rarely enough to move. A hair patch covers the whole top, because it doesn’t borrow from what’s left.",
      ],
    },
    {
      heading: "What each one costs",
      paragraphs: [
        "A transplant is paid for up front, usually by how much hair is moved. A hair patch costs less to begin, and then has service visits and a new base to count.",
        "Compare several years of each, not the first bill. We quote yours at the free demo, before anything is fitted.",
      ],
    },
    {
      heading: "If you change your mind",
      paragraphs: [
        "A hair patch comes off, and the hair beneath grows back as it was. A transplant can’t be undone.",
        "One doesn’t rule out the other. Some men wear a hair patch while they decide, and some come to one after a transplant that didn’t take. If you’ve had surgery, wait until your surgeon says your scalp has healed.",
      ],
    },
    {
      heading: "Which suits you",
      paragraphs: [
        "Choose a transplant if your loss has settled, you have good hair to move, and you want no upkeep. Ask a surgeon, not us.",
        "Choose a hair patch if there’s little hair left to move, you’d rather avoid surgery, or you want to see it now.",
        "At the free demo, your technician looks at your hair and tells you what a hair patch will and won’t do.",
      ],
    },
  ],
  questions: [
    {
      q: "Which looks more natural?",
      a: "Both can look natural, and both can look wrong. A transplant depends on the surgeon and the hair you have; a hair patch on the hairline, the density and the cut.",
    },
    {
      q: "Can I wear a hair patch after a transplant?",
      a: "Yes, once your surgeon says your scalp has healed. Tell your technician at the demo.",
    },
    {
      q: "Can I have a transplant later?",
      a: "Yes. A hair patch moves nothing and cuts nothing out, so the choice stays open. Ask your surgeon when to stop wearing it.",
    },
    {
      q: "Is a transplant permanent?",
      a: "The moved hair usually lasts. The hair around it can go on thinning, which is why repeats are common.",
    },
    {
      q: "Does a hair patch hurt?",
      a: "No. There are no needles and no cuts. The hair under the base is trimmed, and the hair patch is bonded to the skin.",
    },
  ],
};
