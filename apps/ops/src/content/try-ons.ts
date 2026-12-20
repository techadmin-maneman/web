// What a try-on was asked to show, on a person's Timeline: how far their hair loss had gone and, on one made while the
// site still asked for it, the colour.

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

/** "Crown, black", "Crown", or null where neither was kept. */
export function tryOnChosen(stage: string | null, colour: string | null): string | null {
  const parts = [STAGES[stage ?? ""], COLOURS[colour ?? ""]].filter((part) => part !== undefined);
  return parts.length === 0 ? null : parts.join(", ");
}
