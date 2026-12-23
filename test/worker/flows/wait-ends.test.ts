// How long a move proposed to a client stays open (src/domain/flows/wait-ends.ts), by the wait ops set in the flow of moves.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { waitEndsAt } from "../../../src/domain/flows/wait-ends.ts";
import { NOW } from "../helpers.ts";
import { opsPublish } from "./edits.ts";

const HOUR = 3_600_000;

it.each([
  [{ hours: 24 }, 24],
  [{ days: 1 }, 24],
  [{ days: 2 }, 48],
] as const)("is open for %o from when it was asked, and not until a midnight", async (longest, hours) => {
  await opsPublish("moves", (flow) => ({
    ...flow,
    steps: flow.steps.map((step) =>
      step.id === "answer" && step.kind === "wait" && "events" in step.until
        ? { ...step, until: { ...step.until, longest } }
        : step,
    ),
  }));
  const ends = await waitEndsAt(env.DB, { flow: "moves", wait: "answer" }, NOW, () => null);
  expect(ends).toEqual(new Date(NOW.getTime() + hours * HOUR));
});
