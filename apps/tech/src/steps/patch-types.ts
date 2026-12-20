// The types a hair patch someone wears may be, as a technician picks one (./ServicedPatch.tsx, ./CurrentPatch.tsx).

import { PATCH_KINDS, type PatchKind } from "@rules/config/patch-kinds.ts";
import { steps } from "../content.ts";

export type WornType = Exclude<PatchKind, "none">;

const WORN: readonly WornType[] = PATCH_KINDS.filter((kind) => kind !== "none");

// Read as the step is drawn, so each label is in the language now.
export const patchTypes = () => WORN.map((id) => ({ id, label: steps.currentPatch.kinds[id] }));
