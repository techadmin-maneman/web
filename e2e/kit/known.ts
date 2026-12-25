// The samples that look as they do at rest, or are cut, and why each is let stand. Any other fails the picture run
// (./pictures.kit.ts), and so does one on this list that no longer does: the list may only get shorter.

import type { KIT_LOOKS } from "./looks.ts";

type Look = (typeof KIT_LOOKS)[number]["name"];

const CONSOLE: readonly Look[] = ["ops-light", "ops-dark"];
const APPS: readonly Look[] = ["app", "tech"];
const PHONES: readonly Look[] = ["site-390", ...APPS];
const DESKS: readonly Look[] = ["site-1440", ...CONSOLE];
const ALL: readonly Look[] = [...PHONES, ...DESKS];

export interface Known {
  /** How the run's own line on it begins (./judge.ts). */
  readonly line: string;
  readonly looks: readonly Look[];
  readonly why: string;
}

const known = (looks: readonly Look[], why: string, ...lines: readonly string[]): readonly Known[] =>
  lines.map((line) => ({ line, looks, why }));

export const KNOWN: readonly Known[] = [
  // By design
  ...known(
    ["site-390", "site-1440"],
    "the site draws no arrow after a link (site/src/styles/global.css, --link-mark)",
    "TextLink: Tone: plain = In a new tab",
  ),
  ...known(ALL, "its screen gives a link its look (router.tsx)", "Link: At rest = Chosen"),
  ...known(
    ALL,
    "on paper its words are in full ink already",
    "ToggleButton: Pointer over = ",
    "ToggleButton: Pointer over (card) = ",
    "ToggleButton: Pressed = ",
    "ToggleButton: Pressed (card) = ",
  ),
  ...known(
    CONSOLE,
    "on the console's grey its words are in full ink already (apps/ops/src/styles/tokens.css, --segmented-text)",
    "Segmented: Pointer over = ",
    "Segmented: Pressed = ",
  ),
  ...known(CONSOLE, "the console draws a Delete as its icon, given one or not", "DeleteAction: At rest = With an icon"),
  ...known(
    [...PHONES, "site-1440"],
    "its ground under a pointer shows on the console's cards alone",
    "ListRow: Pointer over = ",
    "ListRow: Pressed = ",
  ),
  ...known(
    [...PHONES, "site-1440"],
    "a table's row is lit in the console alone, whose cards are not its ground's colour",
    "RowOpener: Pointer over (card) = ",
    "RowOpener: Pressed (card) = ",
  ),
  ...known(
    [...PHONES, "site-1440"],
    "a page's name is lit in the console alone, as a row is",
    "SubNav: Pointer over = ",
  ),
  ...known(DESKS, "folded, it hides its names, which a tip says", 'SideNav: Folded: "'),
  ...known(PHONES, "one column on a phone", "Split: Look: side = Look: even"),
  ...known(PHONES, "a phone's table has no heads", "SortButton: "),
  ...known(
    PHONES,
    "on a phone the sort always shows, a box with its words",
    "Narrowing: At rest (card) = Once a head gives way (card)",
  ),
  ...known(
    ["app"],
    "its ring is drawn for the photograph it stands on, which this run hides",
    "Compare: Keyboard focus = ",
  ),
  // Faults of the parts, each for the change that draws the part anew
  ...known(
    ALL,
    "it has no look of its own that cannot be used",
    "Pressable: At rest = Not usable",
    "Pressable: Not usable = ",
    "Segmented: At rest = Not usable",
    "Segmented: At rest (card) = Not usable (card)",
    "Segmented: Not usable = ",
    "Segmented: Not usable (card) = ",
  ),
  ...known(
    ALL,
    "on navy it has none either",
    "ToggleButton: At rest (ink) = Not usable (ink)",
    "ToggleButton: Not usable (ink) = ",
  ),
  ...known(
    ALL,
    "no star is drawn until it is closed to change, and none is paler",
    "StarRating: Empty = Not usable",
    "StarRating: Not usable = ",
  ),
  ...known(
    ALL,
    "a pointer only darkens its edge, which the strip it stands in takes away",
    "StatTile: Pointer over = ",
  ),
  ...known(ALL, "nothing says that it opens", "ProblemCard: At rest = Opens: At rest"),
  ...known(
    ["ops-light"],
    "its ground under a pointer is the one it has",
    "ProblemCard: Opens: Pointer over = ",
    "ProblemCard: Opens: Pressed = ",
  ),
  ...known(
    ["site-390", "site-1440"],
    "its ring is the site's ordinary brass, faint on a photograph",
    "Compare: Keyboard focus = ",
  ),
  ...known(
    ["site-390", "site-1440"],
    "no page of the site draws one, and its ring is lost on a card there",
    "FilePick: Chosen: Keyboard focus (card) = without it",
    "Stepper: Keyboard focus (card) = without it",
    "Stepper: Typed too: Keyboard focus (card) = without it",
  ),
  ...known(
    ["ops-dark"],
    "no screen of the console draws one, and its greys are alike in the dark",
    "Stepper: Pointer over (card) = without it",
    "Stepper: Typed too: Pointer over (card) = without it",
    "CodeField: Checking = Not usable",
    "CodeField: Checking (card) = Not usable (card)",
  ),
  ...known(["ops-dark"], "its name is underlined in a hairline's grey, dark on dark", "Apart: Pointer over = "),
  ...known(ALL, "nothing says that it opens", "ComparePair: At rest = Opens: At rest"),
  ...known(
    APPS,
    "the console's menu, whose ring is navy on navy in an app",
    "NavAccount: Keyboard focus (ink) = ",
    "NavButton: Keyboard focus (ink) = ",
    "NavItem: Keyboard focus (ink) = ",
    "NavSubItem: Keyboard focus (ink) = ",
  ),
  ...known([...APPS, ...CONSOLE], "its ring is the visit's own colour", "DayColumn: Keyboard focus = "),
  ...known(
    ["site-390", "site-1440"],
    "the console's lists and menus, whose ring is brass on white on the site",
    "PickList: Keyboard focus (card) = ",
  ),
  ...known(
    ["site-1440"],
    "the console's lists and menus, whose ring is brass on white on the site",
    "open-menu: Keyboard focus",
  ),
  ...known(
    PHONES,
    "its hours are cut on a phone, where no screen draws it",
    "DayTimeline: At rest: ",
    "DayTimeline: Pointer over: ",
    "DayTimeline: Keyboard focus: ",
  ),
];
