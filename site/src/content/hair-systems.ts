// The hair systems' pages (docs/decisions/0373-the-hair-system-pages.md): /hair-systems, the range, and
// /hair-systems/<slug>, a page for each of the four. What the range's table says of each (its base, how long it lasts
// and how often it is serviced) is read from the table (src/lib/hair-systems.ts), but a few questions and reasons say it
// again, as Celebrity's "Why four months?" does: when the table changes, change those here by hand.
//
// No price, supplier or model is named. Weights and lengths are the suppliers' own figures.

export type HairSystemSlug = "essential" | "active" | "natural" | "celebrity";

export interface Question {
  readonly q: string;
  readonly a: string;
}

interface Photo {
  readonly file: string;
  readonly alt: string;
}

/** A poor hair system's way with something, and ours. */
interface Against {
  readonly poor: string;
  readonly ours: string;
}

/** Each thing a page's details may give. */
export type Detail =
  "base" | "hairline" | "knots" | "rim" | "density" | "hair" | "tied" | "colour" | "length" | "wave" | "weight";

export interface HairSystem {
  /** Its address under /hair-systems/. */
  readonly slug: HairSystemSlug;
  /** Its name in the range, after "Mane Man". */
  readonly name: string;
  readonly pageTitle: string;
  /** The line a search engine shows beneath the title. */
  readonly description: string;
  readonly madeFor: string;
  readonly lead: string;
  readonly picture: Photo;
  /** How it's made, in three. */
  readonly parts: readonly (Photo & { readonly title: string; readonly body: string; readonly meta: string })[];
  /** What gives a poor one away, where it differs from one of ours to the next. */
  readonly against: { readonly knots: Against; readonly edge: Against };
  /** Its own details; every hair system's are hairSystemPage.details.everyOne. */
  readonly details: Partial<Readonly<Record<Detail, string>>>;
  /** Three of its details as the range's table gives them. */
  readonly short: { readonly knots: string; readonly rim: string; readonly density: string };
  readonly chooseIf: readonly string[];
  readonly lookAt: readonly { readonly slug: HairSystemSlug; readonly reason: string }[];
  /** Its answer to "Which one is for you?" */
  readonly pick: string;
  readonly questions: readonly Question[];
}

export const rangePage = {
  pageTitle: "Four hair systems, side by side — Mane Man",
  description:
    "Essential, Active, Natural and Celebrity: four hair systems in 100% real human hair, compared by base, hairline, airflow and life.",
  sideBySide: "Side by side",
  which: {
    title: "Which one is for you?",
    lead: "Confirmed with your technician at the consultation.",
  },
};

export const hairSystemPage = {
  made: "How it’s made",
  details: {
    title: "The details",
    more: "What each part means",
    labels: {
      base: "Base",
      hairline: "Hairline",
      knots: "Knots",
      rim: "Rim",
      density: "Density",
      hair: "Hair",
      tied: "Tied",
      colour: "Colour",
      length: "Length",
      wave: "Wave",
      weight: "Weight",
    },
    /** Alike in all four. */
    everyOne: {
      hairline: "Lace front, knots bleached",
      hair: "100% real human hair",
      tied: "By hand",
      colour: "Matched to forty samples, grey included",
      length: "5 to 6\u00a0inches, cut to you",
      wave: "Slight and natural",
    },
  },
  chooseIf: "Choose it if",
  lookAt: "Look at another if",
  others: "Against the others",
};

export const givesAway = {
  title: "What gives a hair system away",
  lead: "Check any hair system for these.",
  poor: "A poor one",
  hairline: {
    label: "The hairline",
    poor: "A hard edge, or a row of dark dots",
    ours: "Lace, its knots bleached until they disappear",
  },
  /** The range's own line; each hair system's page has its own (HairSystem.against). */
  knots: {
    label: "The knots",
    poor: "Thick at the root, or loose enough to shed",
    ours: "Every hair tied in by hand",
  },
  hair: { label: "The hair", poor: "Synthetic, with a shine in sunlight", ours: "100% real human hair" },
  density: { label: "How much of it", poor: "Too much for a man’s age", ours: "Matched to the hair at your sides" },
  edge: { label: "The edge" },
  fit: { label: "The fit", poor: "One size, posted in a box", ours: "Measured, cut and fitted at your home" },
};

// Said of more than one hair system. Each page takes a copy, so the Words page changes that page's alone.
const LACE_FRONT = {
  title: "A bleached lace front",
  body: "Up to an inch of lace along the hairline, its knots lightened until they disappear.",
  meta: "The hairline",
};
const THICK_KNOTS = { poor: "Thick, and dark at the root", ours: "One small knot for each hair, tied by hand" };
const PARTING = {
  q: "Can I part my hair?",
  a: "Yes, but up close a parting can show the mesh. Natural and Celebrity show scalp.",
};
const PRICE = { q: "When do I hear the price?", a: "At the free consultation, before anything is fitted." };
const SINGLE_KNOTTING = {
  q: "What is single knotting?",
  a: "Each hair is tied into the base by hand, with one small knot. It lies finer and flatter than a double knot.",
};
const SWIMMING = {
  q: "Can I swim, shower and sleep in it?",
  a: "Yes to all three. Chlorine and sea salt shorten its life, so rinse it in fresh water after a swim.",
};

/** In the range's order (./site/home.ts). */
export const hairSystems: readonly HairSystem[] = [
  {
    slug: "essential",
    name: "Essential",
    pageTitle: "Essential: fine mono hair system — Mane Man",
    description:
      "Mane Man Essential: a fine mono hair system with a bleached lace front, made for everyday wear. 100% real human hair, fitted at your home.",
    madeFor: "Made for everyday wear",
    lead: "The strongest base we fit, and the one that lasts longest.",
    picture: {
      file: "hair-system-essential.jpg",
      alt: "The base of Mane Man Essential: a fine mono top, a clear rim and a lace front",
    },
    parts: [
      {
        file: "hair-system-essential-base.jpg",
        alt: "A mono base stretched between two hands",
        title: "Fine mono",
        body: "A fine, tough mesh. It breathes, takes the most hair, and outlasts every other base.",
        meta: "The base",
      },
      {
        file: "hair-system-essential-hairline.jpg",
        alt: "A lace hairline laid along a finger, the hair starting from the skin",
        ...LACE_FRONT,
      },
      {
        file: "hair-system-essential-knots.jpg",
        alt: "The knots on the inside of a mono base, up close",
        title: "Double-knotted",
        body: "Each hair tied twice at the sides and back, where a hair system works hardest.",
        meta: "The knots",
      },
    ],
    against: {
      knots: { poor: "Loose, so the hair sheds", ours: "Tied by hand, twice at the sides and back" },
      edge: { poor: "Glue on the mesh itself", ours: "A PU rim, so tape never touches the mesh" },
    },
    details: {
      knots: "Double, at the sides and back",
      rim: "PU, where the tape holds",
      density: "100% or 120%, to match yours",
      weight: "From 43\u00a0g",
    },
    short: { knots: "Double", rim: "PU", density: "100% or 120%" },
    chooseIf: ["It’s your first hair system.", "You want the one that lasts longest.", "You wear your hair forward."],
    lookAt: [
      { slug: "active", reason: "You train, play or work outdoors." },
      { slug: "celebrity", reason: "Your hairline is seen up close." },
    ],
    pick: "Everyday wear that lasts",
    questions: [
      {
        q: "What does Essential give up?",
        a: "Airflow, against Active. A parting that shows scalp, against Natural and Celebrity.",
      },
      {
        q: "Why double knots?",
        a: "They hold harder, so the hair sheds less. At the hairline, the knots are bleached until they disappear.",
      },
      { ...PARTING },
      { ...SWIMMING },
      { ...PRICE },
    ],
  },
  {
    slug: "active",
    name: "Active",
    pageTitle: "Active: French lace hair system — Mane Man",
    description:
      "Mane Man Active: a French lace hair system, single-knotted, made for the gym and sport. 100% real human hair, fitted at your home.",
    madeFor: "Made for the gym and sport",
    lead: "A French lace top. Nothing we fit breathes better.",
    picture: {
      file: "hair-system-active.jpg",
      alt: "The base of Mane Man Active: a French lace top, a lace front and a clear rim",
    },
    parts: [
      {
        file: "hair-system-active-base.jpg",
        alt: "Steam passing through a French lace base",
        title: "French lace",
        body: "The finest, softest mesh, and the most breathable. Air passes straight through.",
        meta: "The base",
      },
      {
        file: "hair-system-active-hairline.jpg",
        alt: "A lace hairline against the skin, up close",
        ...LACE_FRONT,
      },
      {
        file: "hair-system-active-knots.jpg",
        alt: "The mesh of a lace base, up close",
        title: "Single-knotted",
        body: "One small knot for each hair. Fine and flat, so the lace stays soft.",
        meta: "The knots",
      },
    ],
    against: {
      knots: { ...THICK_KNOTS },
      edge: { poor: "Glue on the mesh itself", ours: "A clear PU rim, so tape never touches the mesh" },
    },
    details: {
      knots: "Single",
      rim: "Clear PU, unseen at the temples",
      density: "100% or 120%, to match yours",
      weight: "From 42\u00a0g",
    },
    short: { knots: "Single", rim: "Clear PU", density: "100% or 120%" },
    chooseIf: [
      "You train, play or work outdoors.",
      "You feel the Delhi summer.",
      "You want a natural hairline on one visit a month.",
    ],
    lookAt: [
      { slug: "natural", reason: "You wear a parting." },
      { slug: "celebrity", reason: "Your hairline is seen up close." },
    ],
    pick: "I train, swim or sweat",
    questions: [
      {
        q: "Can I train in it every day?",
        a: "Yes. Lace lets the most air through, and the tape holds the rim, never the mesh.",
      },
      { ...SINGLE_KNOTTING },
      { ...SWIMMING },
      { ...PARTING },
      {
        q: "Is lace delicate?",
        a: "It wants a gentle wash and no rubbing. Your technician does the rest at each visit.",
      },
      { ...PRICE },
    ],
  },
  {
    slug: "natural",
    name: "Natural",
    pageTitle: "Natural: silk over lace hair system — Mane Man",
    description:
      "Mane Man Natural: a silk over lace hair system with every knot hidden, so a parting shows scalp. 100% real human hair, fitted at your home.",
    madeFor: "Made for a visible parting",
    lead: "Silk over lace, every knot hidden. Part it, and you see scalp.",
    picture: {
      file: "hair-system-natural.jpg",
      alt: "The inside of Mane Man Natural: a silk top, a lace front and a rim at the sides",
    },
    parts: [
      {
        file: "hair-system-natural-base.jpg",
        alt: "The inside of a silk over lace base, up close",
        title: "Silk over lace",
        body: "Hair is knotted onto lace, then drawn up through silk, so every knot sits hidden.",
        meta: "The base and the knots",
      },
      {
        file: "hair-system-natural-hairline.jpg",
        alt: "A lace front lifted over a finger, the hairline along its edge",
        ...LACE_FRONT,
      },
      {
        file: "hair-system-natural-parting.jpg",
        alt: "A parting up close, with scalp between the hairs",
        title: "A parting like your own",
        body: "Part it across the silk, and it shows scalp, not mesh.",
        meta: "The parting",
      },
    ],
    against: {
      knots: { poor: "On show at every parting", ours: "Hidden between two layers" },
      edge: { poor: "Glue on the mesh itself", ours: "An NPU rim, so tape never touches the mesh" },
    },
    details: {
      knots: "Hidden between the layers",
      rim: "NPU, reinforced with mesh",
      density: "100%",
    },
    short: { knots: "Hidden", rim: "NPU", density: "100%" },
    chooseIf: ["You wear a parting.", "You want it to last longer than Celebrity.", "You want one visit a month."],
    lookAt: [
      { slug: "active", reason: "You sweat most days." },
      { slug: "celebrity", reason: "Your hairline is seen up close." },
    ],
    pick: "I wear a parting",
    questions: [
      {
        q: "Does the parting look real?",
        a: "Yes. The knots sit between two layers, so a parting shows scalp, not mesh.",
      },
      {
        q: "Natural or Celebrity?",
        a: "Natural lasts longer, on one visit a month. Celebrity has the better hairline.",
      },
      { q: "Will it be hot?", a: "It breathes as well as Essential, and less than Active." },
      { ...SWIMMING },
      { ...PRICE },
    ],
  },
  {
    slug: "celebrity",
    name: "Celebrity",
    pageTitle: "Celebrity: thin skin hair system — Mane Man",
    description:
      "Mane Man Celebrity: a thin skin hair system with a bleached lace front, made for a close look. 100% real human hair, fitted at your home.",
    madeFor: "Made for a close look",
    lead: "A base so thin, the hair seems to grow from your scalp.",
    picture: {
      file: "hair-system-celebrity.jpg",
      alt: "The base of Mane Man Celebrity: a clear, thin skin top and a lace front",
    },
    parts: [
      {
        file: "hair-system-celebrity-base.jpg",
        alt: "A clear, thin skin base held in two hands",
        title: "Thin skin",
        body: "A clear film, 0.08 to 0.10\u00a0mm thin: about the width of a hair. No mesh to see.",
        meta: "The base",
      },
      {
        file: "hair-system-celebrity-hairline.jpg",
        alt: "A lace hairline laid along two fingers, the hair starting from the skin",
        ...LACE_FRONT,
      },
      {
        file: "hair-system-celebrity-knots.jpg",
        alt: "Hair rising from a thin skin base, up close",
        title: "Single-knotted",
        body: "One small knot for each hair, so it seems to grow from the scalp.",
        meta: "The knots",
      },
    ],
    against: {
      knots: { ...THICK_KNOTS },
      edge: { poor: "Thick, with a shine", ours: "A clear film, 0.08 to 0.10\u00a0mm thin" },
    },
    details: {
      base: "Thin skin, 0.08 to 0.10\u00a0mm",
      knots: "Single",
      density: "100%",
      weight: "About 52\u00a0g",
    },
    short: { knots: "Single", rim: "None", density: "100%" },
    chooseIf: [
      "Your hairline is seen up close, or on camera.",
      "You want our best hairline.",
      "Two visits a month suit you.",
    ],
    lookAt: [
      { slug: "natural", reason: "You wear a parting, and want it to last longer." },
      { slug: "active", reason: "You sweat most days." },
    ],
    pick: "My hairline is seen up close",
    questions: [
      {
        q: "Why two visits a month?",
        a: "Skin holds oil against the scalp, so the bond lifts sooner. Two visits keep it flat.",
      },
      { ...SINGLE_KNOTTING },
      { q: "Why four months?", a: "The thinner the base, the better it looks and the sooner it wears." },
      {
        q: "Can I train in it?",
        a: "Yes, but it breathes the least of the four. If you train most days, look at Active.",
      },
      { ...SWIMMING },
      { ...PRICE },
    ],
  },
];
