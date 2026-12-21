// The GST a first price opens on in the console (docs/decisions/0415-gst-by-what-is-sold.md), in a file of its own, as the
// console loads it with its prices.

import { ADD_ON_GST } from "../config/gst.ts";

/**
 * In percent, ops' to change: 5 for what is a service alone, which takes no input credit; an add-on's (ADD_ON_GST); 18
 * for a hair patch, and for a fit's or a replacement's late fee.
 */
export const usualGst = (item: string): number => {
  if (item.startsWith("add_on:")) return ADD_ON_GST.percent;
  return item === "service" || item === "consultation" ? 5 : 18;
};
