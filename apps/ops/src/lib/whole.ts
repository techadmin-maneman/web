// A figure typed as text: whether it is a whole number, said of its box.

import { WHOLE_NUMBER } from "../content/common.ts";

/** What a box says of text that is not a whole number; nothing while it is empty. */
export const notWhole = (typed: string): string | null => (/^\d*$/.test(typed.trim()) ? null : WHOLE_NUMBER);
