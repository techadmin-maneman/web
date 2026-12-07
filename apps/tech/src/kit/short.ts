// How far the kit falls short of the next seven days, what is on its way counted.

import type { Kit } from "../api.ts";

type Need = Kit["forecast"][number];

/** Whether the kit holds what the week needs of an item now. */
export const isEnough = (item: Need): boolean => item.need <= Math.max(item.have, 0);

/** How much more of an item the week needs than the kit holds and has coming, in the item's unit; nought for enough. */
export const shortOf = (item: Need): number => Math.max(item.need - Math.max(item.have, 0) - item.coming, 0);
