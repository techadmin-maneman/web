// The types of hair patch someone may wear that we did not supply (docs/decisions/0407-the-patch-they-wear.md): the rules
// about them are src/policy/current-patch.ts's.

export const PATCH_KINDS = ["none", "french_lace", "mono", "silk", "skin", "not_known"] as const;
export type PatchKind = (typeof PATCH_KINDS)[number];

/** Each type, as staff and the person themselves read it. */
export const PATCH_NAMES: Readonly<Record<PatchKind, string>> = {
  none: "None",
  french_lace: "French lace",
  mono: "Mono",
  silk: "Silk",
  skin: "Skin",
  not_known: "Not known",
};
