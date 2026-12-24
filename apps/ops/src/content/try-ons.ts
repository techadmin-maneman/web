// A person's try-ons, under Photos on their page, and what each was asked to show, there and on their Timeline: how far their hair loss had gone and, on one made while the
// site still asked for it, the colour.

import { keptWhole } from "@maneman/web-kit/kept-whole";

export const tryOns = {
  title: "Try-ons",
  names: { photo: "Before", look: "After" },
  deleted: { photo: "Photo deleted", look: "Look deleted" },
  alt: {
    photo: (date: string) => `Their photo, ${date}`,
    look: (date: string) => `Their look, ${date}`,
  },
  compareOf: (date: string) => `Compare the try-on of ${date}`,
  titleOf: (date: string) => keptWhole(`Try-on of ${date}`),
  compare: "Compare before and after",
  at: (at: number) => `${String(at)}% before, ${String(100 - at)}% after`,
} as const;

const STAGES: Readonly<Record<string, string | undefined>> = {
  crown: "Crown",
  receding: "Receding",
  advanced: "Advanced",
};

const COLOURS: Readonly<Record<string, string | undefined>> = {
  black: "black",
  brown: "brown",
  lightBrown: "light brown",
  grey: "grey",
  silver: "silver",
  white: "white",
};

/** "Crown": where they are losing hair; null for none kept. */
export const stageNamed = (stage: string | null): string | null => STAGES[stage ?? ""] ?? null;

/** "Crown, black", "Crown", or null where neither was kept. */
export function tryOnChosen(stage: string | null, colour: string | null): string | null {
  const parts = [STAGES[stage ?? ""], COLOURS[colour ?? ""]].filter((part) => part !== undefined);
  return parts.length === 0 ? null : parts.join(", ");
}
