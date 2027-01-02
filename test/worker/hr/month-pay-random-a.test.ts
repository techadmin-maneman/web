// Visit pay, arrears and holiday pay over months sent in any order (./month-pay-seeds.ts), the first twenty seeds: a file runs
// as many as its Worker's timers allow, as each call to Frappe sets one.

import { beforeEach, it } from "vitest";
import { runMonthPay, setUp } from "./month-pay-seeds.ts";

beforeEach(setUp);

it.each(Array.from({ length: 20 }, (_, nth) => nth + 1))(
  "pays each visit and holiday once, seed %i",
  runMonthPay,
  30_000,
);
