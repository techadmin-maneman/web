// Expense reports over months sent in any order (./expenses-seeds.ts), twenty more: a file runs as many as its
// Worker's timers allow, as each call to Frappe sets one.

import { beforeEach, it } from "vitest";
import { quiet, runExpenses } from "./expenses-seeds.ts";

beforeEach(quiet);

it.each(Array.from({ length: 20 }, (_, nth) => nth + 41))("pays each report once, seed %i", runExpenses, 30_000);
