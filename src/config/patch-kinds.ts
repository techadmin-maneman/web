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
