// The guide at /guides/what-a-hair-patch-costs: what decides the cost, with no price in it.

import { GUARANTEE } from "@maneman/web-kit/guarantee";
import type { Guide } from "../guides.ts";
import { visitLength } from "../service.ts";

export const whatAHairPatchCosts: Guide = {
  slug: "what-a-hair-patch-costs",
  picture: {
    file: "guide-materials.jpg",
    alt: "The inside of a hair patch: a mono base with a lace border, the hair around it",
  },
  publish: true,
  published: "2026-10-11",
  updated: "2026-12-22",
  title: "What decides the cost of a hair patch",
  searchTitle: "Hair patch cost: what decides the price — Mane Man",
  description:
    "What decides the price of a hair patch, what you pay for and when, and why you hear the price before anything is fitted.",
  lead: "You hear the price at a free demo, before anything is fitted.",
  inShort: [
    "The base decides the price most: mono, lace, silk or skin.",
    "Then the area it covers, and how much hair is tied into it.",
    "You pay for the hair patch and for service visits. No demo fee, no deposit, no package.",
    "A base wears in months, so count the year, not only the first day.",
  ],
  sections: [
    {
      heading: "What you pay for",
      paragraphs: [
        "Two things: the hair patch, and the visits that look after it.",
        `The first fit takes ${visitLength.firstFit}. Your technician trims the hair beneath the base, bonds the hair patch to your skin, cuts it into your own hair and styles it. You see it in the mirror before they leave.`,
        "After that comes a service visit about once a month. Your technician lifts the hair patch, cleans the base and your scalp, bonds it again and refreshes the cut.",
        "The demo is free, and so is saying no. There is no deposit, and no package to buy.",
      ],
      picture: {
        file: "step-service.jpg",
        alt: "A technician’s kit laid out: scalp protector, bond, solvent, scissors, clippers and a brush",
        caption: "What comes to a visit: bond, solvent, scissors, clippers.",
      },
    },
    {
      heading: "The base matters most",
      paragraphs: [
        "The base is the part you never see, and it makes the most difference. Each kind is made differently, looks different up close and lasts a different time.",
        "Mono: a fine, tough mesh. It takes the most hair and lasts longest, about eight months.",
        "Lace: the softest mesh, and the coolest to wear. It suits the gym and a Delhi summer, and lasts about six months.",
        "Silk: every knot sits hidden between two layers, so a parting shows scalp. It lasts about six months.",
        "Thin skin: a clear film with no mesh to see. It looks the most natural and wears the soonest, in about four months.",
        "Whichever you choose, the hairline is lace, its knots bleached until they vanish.",
      ],
      picture: {
        file: "guide-lasts.jpg",
        alt: "A thin skin base seen from the inside, a clear film ringed with hair",
        caption: "Thin skin: the least to see, and the first to wear.",
      },
    },
    {
      heading: "The area and the density",
      paragraphs: [
        "A hair patch is made to the area you’ve lost. A crown takes a small base; the whole top, from the hairline back, takes a large one, with more hair tied into it.",
        "Density is how much hair that is. We match it to the hair at your sides. More costs more and looks worse: too much hair is what gives a hair patch away.",
        "Colour and grey are matched to your own hair in daylight.",
      ],
      picture: {
        file: "step-consultation.jpg",
        alt: "A tape measure held across a man’s thinning crown",
        caption: "The area is measured at the demo.",
      },
    },
    {
      heading: "Why the hair costs what it does",
      paragraphs: [
        "Every strand is 100% real human hair, and every strand is tied or looped into the base by hand. That is slow work, and it is most of what you are paying for.",
        "Finer work takes longer. Single knots lie flatter than double ones, and the knots along a lace hairline are bleached until they vanish. That is why the front of a hair patch takes the most care.",
        "Synthetic hair is cheaper. It shines in sunlight, tangles sooner and can’t take the heat of a hair dryer, so we don’t fit it.",
      ],
    },
    {
      heading: "Count the year, not the day",
      paragraphs: [
        "A low price on the first day can cost more by the end of the year. A base that wears in a month is bought again and again, and one that needs glue along its whole edge needs far more visits.",
        "To compare two quotes, ask each how long the base lasts, how often it needs a visit, and what a visit costs. Add up twelve months of both.",
        "It’s why we don’t fit ultra-thin skin or full Swiss lace. Both look remarkable, and both are finished in a month or two.",
      ],
    },
    {
      heading: "What a cheap hair patch costs later",
      paragraphs: [
        "The first saving is usually the cut. A hair patch that isn’t cut into your own hair sits on top of it, and everyone can see where one ends and the other begins.",
        "The second is the hairline: dark knots, a hard edge, or hair as thick as a boy’s on a man of fifty. None of those can be put right once the base is made.",
        "The third is what happens next. If no one comes back to lift, clean and bond it, you do it yourself or pay someone else to. Ask who looks after it before you ask what it costs.",
      ],
    },
    {
      heading: "What makes yours last",
      paragraphs: [
        "How you live with a hair patch changes what it costs you. These four habits help most.",
        "Rinse after a swim: chlorine and sea salt both shorten the life of the base.",
        "Keep heat low: a hair dryer on cool, and no straightener near the base.",
        "Keep oil off the hairline: hair oils and some sprays weaken the bond.",
        "Keep your service visits: a clean base bonds better and wears more slowly.",
      ],
      picture: {
        file: "guide-care.jpg",
        alt: "A paddle brush drawn gently through a hair patch",
        caption: "Brush from the ends towards the roots.",
      },
    },
    {
      heading: "Questions to ask before you pay anyone",
      paragraphs: [
        "Ask these of us, or of anyone else.",
        "What is the base made of, and how long does it last? “Imported” and “premium” are not answers.",
        "Is it 100% real human hair? Synthetic hair can’t be cut, washed and styled like your own.",
        "Who cuts it in? The cut is what makes a hair patch yours, and it belongs in the price.",
        "What happens if the fit is wrong? Ours is in writing, below.",
      ],
    },
    {
      heading: "When you hear the price",
      paragraphs: [
        `At the free demo, from your technician, at your home. It takes ${visitLength.consultation}. They look at your hair, measure the area, show you the bases and quote for the one you choose.`,
        "Nothing is fitted until you’ve heard the price and said yes. If it isn’t for you, you owe nothing.",
      ],
    },
  ],
  questions: [
    {
      q: "Why isn’t the price on this page?",
      a: "Because it depends on the base, the area and the density, and your technician sees those at the demo. A figure before then would be a guess.",
    },
    {
      q: "Do I pay a deposit?",
      a: "No. The demo is free, and you hear the price before you decide anything.",
    },
    {
      q: "Is a hair patch cheaper than a transplant?",
      a: "It usually costs less to begin, and it has upkeep: service visits, and a new hair patch when the base wears. A transplant is paid for up front, and many men need a second. Compare several years of both.",
    },
    {
      q: "How often will I need a new one?",
      a: "In months, not years: about eight for mono, six for lace or silk, and four for thin skin. Your technician tells you what to expect from yours.",
    },
    {
      q: "What if the fit isn’t right?",
      a: GUARANTEE,
    },
  ],
};
