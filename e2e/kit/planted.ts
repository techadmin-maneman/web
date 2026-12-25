// Changes planted in the library's page, each one a person can see, that the comparison with the kept picture must fail
// (./pictures.kit.ts). They are planted in the console's light look, whose grounds are pale and close to each other.

import type { KIT_LOOKS } from "./looks.ts";

export const PLANTED_IN: (typeof KIT_LOOKS)[number]["name"] = "ops-light";

interface Planted {
  readonly change: string;
  readonly group: string;
  readonly css: string;
  /** For a change that the judge must name as well: how its line begins (./judge.ts). */
  readonly named?: string;
}

export const PLANTED: readonly Planted[] = [
  {
    change: "a notice's blue as the page's grey",
    group: "messages",
    css: '[data-part="Notice"] { --notice-info-ground: var(--ui-ground); }',
  },
  {
    change: "a refusal's red as a warning's amber",
    group: "messages",
    css: '[data-part="Notice"] { --notice-bad-ground: var(--notice-warning-ground); }',
  },
  {
    change: "a warning's amber as the page's grey",
    group: "messages",
    css: '[data-part="Notice"] { --notice-warning-ground: var(--ui-ground); }',
  },
  {
    change: "a closed box's grey as the page's",
    group: "boxes",
    css: '[data-part="TextInput"] { --ui-box-off: var(--ui-ground); }',
  },
  {
    change: "a notice's words in navy",
    group: "messages",
    css: '[data-part="Notice"] { --ui-text: var(--ink); }',
  },
  {
    change: "a notice moved by 1 px",
    group: "messages",
    css: '[data-part="Notice"] [data-state="A warning"] { position: relative; left: 1px; }',
  },
  {
    change: "a box without its ring",
    group: "boxes",
    css: '[data-part="TextInput"] [data-force="focus-visible"] { outline: none; }',
    named: "TextInput: Keyboard focus = ",
  },
  {
    change: "a row's ground under a pointer as its card's",
    group: "lists",
    css: '[data-part="ListRow"] [data-force="hover"] { background: var(--ui-raised); }',
    named: "ListRow: Pointer over = ",
  },
  {
    change: "a pill as wide as its page",
    group: "boxes",
    css: '[data-part="DayInput"] [data-state="As a pill"] > div > div > * { flex: 1; }',
    named: "DayInput: As a pill: ",
  },
  {
    change: "a lock past the end of its box",
    group: "boxes",
    css: `[data-part="TextInput"] [data-state="Can’t be changed"] div:has(> input) { max-width: none; }`,
    named: "TextInput: Can’t be changed: ",
  },
];
