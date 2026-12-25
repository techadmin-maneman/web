// Changes planted in the library's page, each one a person can see, that the comparison with the kept picture must fail
// (./pictures.kit.ts). They are planted in the console's light look, whose grounds are pale and close to each other.

import type { KIT_LOOKS } from "./looks.ts";

export const PLANTED_IN: (typeof KIT_LOOKS)[number]["name"] = "ops-light";

interface Planted {
  readonly change: string;
  readonly group: string;
  readonly css: string;
  /** For a change that takes a state's look away: how the judge's own line on it begins (./judge.ts). */
  readonly unshown?: string;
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
    unshown: "TextInput: Keyboard focus = ",
  },
  {
    change: "a row's ground under a pointer as its card's",
    group: "lists",
    css: '[data-part="ListRow"] [data-force="hover"] { background: var(--ui-raised); }',
    unshown: "ListRow: Pointer over = ",
  },
];
