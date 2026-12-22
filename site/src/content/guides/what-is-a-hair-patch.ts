// The guide at /guides/what-is-a-hair-patch: what a hair patch is.

import type { Guide } from "../guides.ts";
import { visitLength } from "../service.ts";

export const whatIsAHairPatch: Guide = {
  slug: "what-is-a-hair-patch",
  picture: {
    file: "guide-what-is-a-hair-system.jpg",
    alt: "A hair patch turned over: its fine base, lace at the front, the hair around it",
  },
  publish: true,
  published: "2026-10-11",
  updated: "2026-12-22",
  title: "What a hair patch is",
  searchTitle: "What is a hair patch? Non-surgical hair replacement",
  description:
    "100% real human hair on a fine base, bonded to the skin. What a hair patch is made of, and how it stays on for weeks.",
  lead: "100% real human hair, a fine base, and a hairline that passes a close look.",
  inShort: [
    "A hair patch is 100% real human hair, tied by hand into a fine base.",
    "It is bonded to the skin over the area you’ve lost, and cut into your own hair.",
    "It stays on for weeks: you shower, sleep and train in it.",
    "There is no surgery, and it can be taken off.",
  ],
  sections: [
    {
      heading: "What a hair patch is",
      paragraphs: [
        "A hair patch replaces the hair you’ve lost with real hair, without surgery. It is a thin base, shaped to the bare or thinning part of your head, with human hair tied into it strand by strand.",
        "It is bonded to your skin, then cut and styled with the hair you still have, so the two read as one. You may hear it called a toupee, or non-surgical hair replacement. They mean the same thing.",
      ],
    },
    {
      heading: "What it’s made of",
      paragraphs: [
        "The hair is 100% real human hair. You can wash it, cut it and style it like your own. It doesn’t grow, so the cut stays as it was left.",
        "The base is what the hair is tied into. The thinner it is, the better it looks and the sooner it wears.",
        "Mono: a fine, tough mesh that breathes, and outlasts every other base.",
        "Lace: the finest, softest mesh, and the coolest to wear.",
        "Silk: two layers with the knots hidden between them, so a parting shows scalp.",
        "Thin skin: a clear film, with no mesh to see.",
      ],
      picture: {
        file: "guide-materials.jpg",
        alt: "The inside of a hair patch: a mono base with a lace border, the hair around it",
        caption: "Mono at the centre, lace at the front, a clear rim for the bond.",
      },
    },
    {
      heading: "The hairline",
      paragraphs: [
        "The front is what people see, so every hairline we fit is lace. Its knots are bleached until they vanish, and the edge melts into the skin of your forehead.",
        "Your technician draws the line on your forehead in pencil, and you agree it before anything is fitted. The hairline that suits you at forty is not the one you had at eighteen.",
      ],
      picture: {
        file: "guide-fitted.jpg",
        alt: "A fitted hair patch from the side, blended into the client’s own hair",
        caption: "Fitted, then cut into the hair at the sides.",
      },
    },
    {
      heading: "How it stays on",
      paragraphs: [
        "With tape and bond made for skin, along the rim of the base. Under the base, your hair is trimmed short, not shaved.",
        "Once the bond has set it holds through a shower, a workout and a night’s sleep. It weakens slowly, over weeks, as your skin makes oil. That is what a service visit is for.",
        "About once a month your technician lifts the hair patch, cleans the base and your scalp, bonds it again and refreshes the cut. Thin skin needs a visit about twice a month.",
      ],
      picture: {
        file: "fit-film-poster.jpg",
        alt: "Strips of tape being laid along the rim of a hair patch’s base",
        caption: "The tape grips the rim, never the mesh.",
      },
    },
    {
      heading: "How it’s fitted",
      paragraphs: [
        "It begins with a free demo at your home. Your technician measures the area, matches your colour and grey to samples in daylight, shows you the bases and tells you the price.",
        "At the fit, the hair beneath the base is trimmed and the skin is cleaned. The hair patch is bonded in place, then cut into your own hair and styled as you like it.",
        "All it needs is a chair in good light and somewhere to wash hair. You see the result in the mirror before your technician leaves.",
      ],
    },
    {
      heading: "Living with it",
      paragraphs: [
        "Keep it dry for the first 48\u00a0hours, while the bond sets. After that, wash it gently with the products your technician recommends, and pat it dry rather than rubbing it.",
        "Brush from the ends towards the roots with a wide-tooth comb or a paddle brush. Keep a hair dryer on cool, and oils away from the hairline.",
        "Sleep with it dry, on a smooth pillowcase. If an edge lifts, don’t glue it yourself: message us, and your technician will put it right.",
      ],
    },
    {
      heading: "Why it isn’t a wig",
      paragraphs: [
        "A wig covers the whole head, is held by tension or clips, and comes off at night. A hair patch covers only the area you’ve lost, is bonded to the skin and stays on for weeks.",
        "The hair at your sides and back stays your own, and it is what the hair patch is matched to.",
      ],
    },
    {
      heading: "Who it suits",
      paragraphs: [
        "Men who’ve lost hair at the front, on top or at the crown, and still have some at the sides. How much you’ve lost matters little: we fit every stage from III to VII.",
        "It suits you if you’d rather not have surgery, if a surgeon has said there’s too little hair to move, or if you want to see the result the same day.",
        "It may not suit you if you want no upkeep at all. And if your scalp is broken, infected or sore, see a doctor first, and tell your technician about any allergy.",
      ],
    },
    {
      heading: "What it won’t do",
      paragraphs: [
        "It won’t regrow your hair, or stop you losing more. As your own hair thins, the next hair patch is made to the new area.",
        "It won’t last for years. The base wears before the hair does, in four to eight months depending on which you choose.",
        "And it isn’t invisible to touch. No one can tell at conversational distance, but someone running a hand through your hair could.",
      ],
    },
  ],
  questions: [
    {
      q: "Will anyone be able to tell?",
      a: "Not at conversational distance. With a hand run back through your hair, someone could.",
    },
    {
      q: "Can I swim, shower and exercise in it?",
      a: "Yes, once the bond has set. Rinse it in fresh water after a swim: chlorine and sea salt shorten the life of the base.",
    },
    {
      q: "Does it damage the hair I still have?",
      a: "The base sits on skin, not on hair, and is bonded where you have little or none. The hair beneath is trimmed short.",
    },
    {
      q: "Can I take it off myself?",
      a: "Leave that to your technician. Pulling at it can tear the base and hurt your skin. If you want it off, message us and we’ll come.",
    },
    {
      q: "How long does fitting take?",
      a: `The first fit takes ${visitLength.firstFit}, at your home. A service visit takes ${visitLength.service}.`,
    },
  ],
};
