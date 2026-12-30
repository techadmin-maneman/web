// What the kit's two screens draw once the kit is read, in one file the phone does not keep (../lib/parts.ts): with no
// signal there is no kit to draw.

import { api } from "../api.ts";
import { onlinePart, withPart } from "../lib/parts.ts";

export const kitPart = onlinePart(() => import("./KitPart.ts"));

/** The kit, once what draws it is here too. */
export const readKit = withPart(api.kit, kitPart);
