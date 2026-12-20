// The types of hair patch someone may wear that we did not supply (docs/decisions/0407-the-patch-they-wear.md): the rules
// about them are src/policy/current-patch.ts's. Each reads as the hair patch of our range it is made like
// (site/src/content/hair-systems.ts), with Others for any that is like none of them.

export const PATCH_KINDS = ["none", "mono", "french_lace", "silk", "skin", "other", "not_known"] as const;
export type PatchKind = (typeof PATCH_KINDS)[number];

/** Each type, as staff and the person themselves read it. */
export const PATCH_NAMES: Readonly<Record<PatchKind, string>> = {
  none: "None",
  mono: "Essential",
  french_lace: "Active",
  silk: "Natural",
  skin: "Celebrity",
  other: "Others",
  not_known: "Not known",
};

const OUR_RANGE = ["mono", "french_lace", "silk", "skin"] as const;

/** A piece of ours by its type's name, from its base as recorded: what it is sold as, "Mane Man Essential", or "Mono". */
export function typeOfBase(base: string): string {
  const said = base.toLowerCase();
  const kind = OUR_RANGE.find(
    (each) => said.includes(PATCH_NAMES[each].toLowerCase()) || said.includes(each.replace("_", " ")),
  );
  return kind === undefined ? base : PATCH_NAMES[kind];
}
