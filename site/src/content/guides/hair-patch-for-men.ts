// The guide at /guides/hair-patch-for-men: how a man chooses a hair patch.

import type { Guide } from "../guides.ts";
import { visitLength } from "../service.ts";

export const hairPatchForMen: Guide = {
  slug: "hair-patch-for-men",
  picture: {
    file: "step-first-fit.jpg",
    alt: "Rishabh, our co-founder, smiling after the fit",
  },
  publish: true,
  published: "2026-12-22",
  updated: "2026-12-22",
  title: "Hair patches for men",
  searchTitle: "Hair patch for men: how to choose one — Mane Man",
  description:
    "How to choose a hair patch for men: by how much hair you’ve lost, how you live and how you wear it. Fitted at home.",
  lead: "The right one depends on how much you’ve lost, and how you live.",
  inShort: [
    "A hair patch covers a receding front, a thin crown or the whole top.",
    "Choose the base by how you live: everyday, sport, a parting, or a close look.",
    "Match the density to your sides, and the hairline to your age.",
    "It’s fitted at your home, and you see it the same day.",
  ],
  sections: [
    {
      heading: "By how much you’ve lost",
      paragraphs: [
        "Hair loss in men tends to follow a pattern: the temples first, then the crown, until the two meet. Doctors number it from I to VII.",
        "The front and temples: the hairline does the work here, so it is drawn on your forehead and agreed with you first.",
        "The crown: a smaller base, blended into the hair around it on every side.",
        "The whole top: a full base from the hairline back, matched to the hair at your sides.",
        "We fit every stage from III to VII. Before that, you may not need one yet, and your technician will say so.",
      ],
      picture: {
        file: "step-consultation.jpg",
        alt: "A tape measure held across a man’s thinning crown",
        caption: "Your technician measures the area at the demo.",
      },
    },
    {
      heading: "By how you live",
      paragraphs: [
        "We fit four hair patches, each made for something different.",
        "Essential: a mono base for everyday wear. It lasts longest, about eight months.",
        "Active: a lace top that breathes, for the gym, sport and hot days.",
        "Natural: a silk top that shows scalp at a parting.",
        "Celebrity: thin skin and the finest hairline, for a close look. It needs a visit about twice a month.",
      ],
      picture: {
        file: "hair-system-active.jpg",
        alt: "The Active hair patch from beneath: a full lace top with a clear rim at the back",
        caption: "Active: a lace top, made to breathe.",
      },
    },
    {
      heading: "The hairline and the hair",
      paragraphs: [
        "A low, straight, thick hairline is what gives a hair patch away. A natural one sits a little higher, curves at the temples and starts softly.",
        "The same goes for density. We match it to the hair at your sides, not to the hair you had at twenty, and match the grey too.",
      ],
      picture: {
        file: "guide-fitted.jpg",
        alt: "A fitted hair patch from the side, blended into the client’s own hair",
        caption: "Matched to the hair at the sides.",
      },
    },
    {
      heading: "Work, sport and sleep",
      paragraphs: [
        "Once the bond has set, live as you did. Helmets and caps are fine; put them on and take them off from the back, away from the hairline.",
        "Sweat is fine too: rinse it out afterwards. After a swim, rinse in fresh water. Sleep with your hair dry, on a smooth pillowcase.",
      ],
    },
    {
      heading: "Your first visit",
      paragraphs: [
        `The demo takes ${visitLength.consultation}, at your home, and it’s free. Your technician measures the area, matches your colour in daylight, draws the hairline and tells you the price.`,
        `If you say yes, the first fit takes ${visitLength.firstFit}, at the same visit or on another day.`,
      ],
    },
  ],
  questions: [
    {
      q: "Am I too young, or too old, for a hair patch?",
      a: "We fit adults of every age. The hairline and the density change with yours, so it looks like your own hair and not someone else’s.",
    },
    {
      q: "Can I wear a turban or a helmet over it?",
      a: "Yes, once the bond has set. Take it off gently, away from the hairline.",
    },
    {
      q: "Will my own hair keep growing?",
      a: "Yes. The hair at your sides and back grows as before, and is trimmed to match at each service visit.",
    },
    {
      q: "Do I have to go to a salon?",
      a: "No. The demo, the fit and every service visit happen at your home.",
    },
  ],
};
