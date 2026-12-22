// Guide and city wording awaiting the owner's yes: staging shows it, tagged, and production keeps what guides.ts says
// (src/lib/guides.ts). Once approved, a draft's words move into guides.ts and leave this file. No price is written
// here either, and the publish gate reads these pages for typed prices too.

import { GUARANTEE } from "@maneman/web-kit/guarantee";
import type { CityWords, Guide } from "./guides.ts";
import { visitLength } from "./service.ts";

/** New wording for a guide already live, by its slug: each part given stands in for the live one. */
export const guideRewrites: Readonly<Record<string, Partial<Guide>>> = {
  "what-a-hair-patch-costs": {
    updated: "2026-12-22",
    title: "What decides the cost of a hair patch",
    lead: "You hear the price at a free demo, before anything is fitted.",
    picture: {
      file: "guide-materials.jpg",
      alt: "The inside of a hair patch: a mono base with a lace border, the hair around it",
    },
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
  },

  "what-is-a-hair-patch": {
    updated: "2026-12-22",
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
          "Keep it dry at first, for as long as your technician tells you, while the bond sets. After that, wash it gently with the products they recommend, and pat it dry rather than rubbing it.",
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
  },

  "hair-patch-or-transplant": {
    updated: "2026-12-22",
    picture: {
      file: "step-first-fit.jpg",
      alt: "A smiling man with a full head of hair, swept to one side, after his first fit",
    },
    inShort: [
      "A transplant is surgery: it moves hair you still have, and shows in 9 to 12\u00a0months.",
      "A hair patch is bonded, not implanted, and shows the same day.",
      "A transplant needs enough hair to move. A hair patch doesn’t.",
      "A hair patch needs upkeep for as long as you wear it.",
    ],
    compare: {
      after: "What each one is",
      columns: ["Transplant", "Hair patch"],
      rows: [
        { label: "No surgery", cells: [false, true] },
        { label: "Visible result", cells: ["9–12\u00a0months", "The same day"] },
        { label: "Covers advanced loss", cells: [false, true] },
        { label: "Reversible", cells: [false, true] },
        { label: "Upkeep", cells: ["Loss carries on; repeats are common", "A service visit about once a month"] },
      ],
    },
    sections: [
      {
        heading: "What each one is",
        paragraphs: [
          "A transplant moves hair you still have, usually from the back of your head, to where it has thinned. A surgeon does it under local anaesthetic, and the moved hair grows in over the months that follow.",
          "A hair patch is 100% real human hair on a fine base, shaped to your scalp and bonded over the area you’ve lost. Nothing is cut or moved.",
        ],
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
  },
};

/** Guides with no page live yet: production has none until they are approved. */
export const newGuides: readonly Guide[] = [
  {
    slug: "hair-patch-for-men",
    publish: false,
    published: "2026-12-22",
    updated: "2026-12-22",
    title: "Hair patches for men",
    searchTitle: "Hair patch for men: how to choose one — Mane Man",
    description:
      "How to choose a hair patch for men: by how much hair you’ve lost, how you live and how you wear it. Fitted at home.",
    lead: "The right one depends on how much you’ve lost, and how you live.",
    picture: {
      file: "step-first-fit.jpg",
      alt: "A smiling man with a full head of hair, swept to one side, after his first fit",
    },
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
  },
  {
    slug: "wig-or-hair-patch",
    publish: false,
    published: "2026-12-22",
    updated: "2026-12-22",
    title: "Wig or hair patch",
    searchTitle: "Wig vs hair patch: the difference — Mane Man",
    description:
      "Wig or hair patch: what each covers, how each stays on, how each looks up close, and which suits the hair you have.",
    lead: "One covers your whole head. The other covers only what you’ve lost.",
    picture: {
      file: "guide-what-is-a-hair-system.jpg",
      alt: "A hair patch turned over: its fine base, lace at the front, the hair around it",
    },
    inShort: [
      "A wig covers the whole head and comes off at night.",
      "A hair patch covers only the area you’ve lost, and stays on for weeks.",
      "A hair patch is cut into your own hair; a wig hides it.",
      "A wig suits total hair loss. A hair patch suits most men’s.",
    ],
    compare: {
      after: "What each one is",
      columns: ["Wig", "Hair patch"],
      rows: [
        { label: "Covers", cells: ["The whole head", "Only the area you’ve lost"] },
        { label: "Held by", cells: ["Tension or clips", "Tape and bond on the skin"] },
        { label: "Stays on at night", cells: [false, true] },
        { label: "Uses your own hair", cells: [false, true] },
        { label: "Upkeep", cells: ["Washed and styled off the head", "A service visit about once a month"] },
      ],
    },
    sections: [
      {
        heading: "What each one is",
        paragraphs: [
          "A wig is a cap of hair that covers your whole head. You put it on in the morning and take it off at night.",
          "A hair patch is a fine base with real human hair tied into it, shaped to the area you’ve lost. It is bonded to your skin and cut into the hair you still have.",
        ],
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
  },
];

/** New wording for a city's page, by the city's name. */
export const cityRewrites: Readonly<Record<string, CityWords>> = {
  Gurgaon: {
    updated: "2026-12-22",
    pageTitle: "Hair patch in Gurgaon, fitted at home — Mane Man",
    description:
      "Hair patches in Gurgaon (Gurugram), fitted at your home. 100% real human hair, matched to yours. No surgery, no salon. The demo is free.",
    heading: "Hair patches in Gurgaon, fitted at your home.",
    body: "Your technician comes to you, matches a hair patch to your own hair and fits it. The demo is free.",
    about: [
      "No salon, and no waiting room. Your technician brings the bases, the colour samples and the tools, and needs only a chair in good light and somewhere to wash hair.",
      "Service visits happen at home too, about once a month. Pick a time that suits you, before work or after it.",
    ],
  },
};
