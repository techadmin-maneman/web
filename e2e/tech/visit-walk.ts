// A whole visit worked as the technician works it, from Start visit to the close, one of each kind
// (steps-no-signal.e2e.ts): each step answered and passed by its own action, whichever step the app opens next.

import type { Page } from "@playwright/test";
import * as techCopy from "../../apps/tech/src/content.ts";
import { expect } from "../support.ts";
import type { Fake } from "./fake-tech.ts";
import { JOB_ID, ONE_VISIT_CHECKLIST, ROHITS_PIECE, ROHITS_PROFILE } from "./fixtures.ts";
import { holding, shots, stepAction, throughTheTasks } from "./steps-fixtures.ts";

const LABEL = "MM-STD-5120-A";

/** The client signed the fit off in their app already: with no signal their answer would never come. */
const SIGNED: Fake["signOff"] = {
  state: "signed",
  checks: null,
  flag_text: null,
  declined_reason: null,
  asked_at: "2026-11-12T07:00:00.000Z",
  asks: 1,
  signed_at: "2026-11-12T07:02:00.000Z",
  guarantee_days: null,
};

/** Each kind of visit, as its card comes. */
export const KINDS = {
  "a service": {},
  "a replacement": {
    type: "replacement",
    pieces: [{ ...ROHITS_PIECE, fitted_at: "2020-07-02" }],
    kitHairSystems: holding("standard", LABEL),
    signOff: SIGNED,
  },
  "a first fit": {
    type: "first_fit",
    service: { tier: "essential", name: "Mane Man Essential" },
    profile: ROHITS_PROFILE,
    kitHairSystems: holding("essential", LABEL),
    signOff: SIGNED,
  },
  "a demo": { type: "consultation" },
  "a demo and fit": {
    type: "consultation",
    oneVisit: true,
    checklist: ONE_VISIT_CHECKLIST,
    kitHairSystems: holding("natural", LABEL),
    signOff: SIGNED,
  },
} satisfies Record<string, Partial<Fake>>;

export type Kind = keyof typeof KINDS;

async function photograph(page: Page): Promise<void> {
  const take = page.getByRole("button", { name: techCopy.capture.take });
  await expect(take).toBeEnabled();
  for (let angle = 1; angle <= 5; angle += 1) {
    await take.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: techCopy.capture.finish }).click();
}

async function answerProfile(page: Page): Promise<void> {
  const words = techCopy.profile;
  await page.getByRole("radio", { name: words.stages.IV, exact: true }).click();
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: words.match.title })).toBeVisible();
  await page.getByRole("textbox", { name: words.measurements.base_length_in }).fill("10");
  await page.getByRole("textbox", { name: words.measurements.base_width_in }).fill("8");
  await stepAction(page).click();
}

async function answerPiece(page: Page, kind: Kind): Promise<void> {
  const words = techCopy.steps.piece;
  // Fit today is chosen already, as the kit holds the one they take.
  if (kind === "a demo and fit") await page.getByRole("radio", { name: "Mane Man Natural", exact: true }).click();
  await page.getByRole("button", { name: words.typeCode }).click();
  await page.getByRole("textbox", { name: words.typedLabel }).fill(LABEL);
  await expect(stepAction(page)).toBeEnabled();
  await stepAction(page).click();
}

async function answerOutcome(page: Page, kind: Kind): Promise<void> {
  const words = techCopy.steps.outcome;
  if (kind === "a demo") {
    await page.getByRole("radio", { name: /^Mane Man Natural/ }).click();
    await stepAction(page).click();
    await page.getByRole("radio", { name: words.yes, exact: true }).click();
  } else await page.getByRole("radio", { name: words.done, exact: true }).click();
  await stepAction(page).click();
  if (kind !== "a demo and fit") return;
  await page.getByRole("dialog").getByRole("button", { name: words.sendLinkAndClose }).click();
}

/** The step's address, and how it is answered. */
const STEPS: Readonly<Record<string, (page: Page, kind: Kind) => Promise<void>>> = {
  "before-photos": photograph,
  "after-photos": photograph,
  checklist: async (page) => {
    await throughTheTasks(page);
    await stepAction(page).click();
  },
  consumables: async (page) => {
    await page.getByRole("button", { name: "One more tape strips" }).click();
    await stepAction(page).click();
  },
  profile: answerProfile,
  piece: answerPiece,
  outcome: answerOutcome,
};

const here = (page: Page) => new URL(page.url()).pathname.slice(`/jobs/${JOB_ID}/`.length);

/** From the job, by Start visit, to the close. Each step is told of as it opens, before it is answered. */
export async function workTheVisit(
  page: Page,
  kind: Kind,
  opened: (step: string) => Promise<void> = () => Promise.resolve(),
): Promise<string[]> {
  const worked: string[] = [];
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page).toHaveURL(/\/before-photos$/);
  while (here(page) !== "done") {
    const step = here(page);
    const answer = STEPS[step];
    if (answer === undefined || worked.includes(step))
      throw new Error(`${kind} came to ${step} after ${worked.join()}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await opened(step);
    await answer(page, kind);
    worked.push(step);
    await expect.poll(() => here(page)).not.toBe(step);
  }
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await opened("done");
  return worked;
}
