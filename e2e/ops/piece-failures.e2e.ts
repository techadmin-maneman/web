// A hair system marked failed by Care, or its failure taken back, on the client's Hair systems tab, and a guarantee
// claim closed with whether its hair system was at fault (docs/decisions/0273-why-a-hair-system-failed.md).

import type { Locator } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { CLIENT, empty, json, keeping, PIECES, type OpsReply } from "./fixtures.ts";
import { openClient, READ_PIECES } from "./clients-fixtures.ts";
import { CLOSABLE, closing, detail, NO_ALERTS, open } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const copy = opsCopy.clients.pieces.failure;
const LIVE = "MM-STD-4417-C";
const FAILED = "MM-STD-4417-B";

test("marks a hair system in wear failed, why from the job sheet’s list and the day, and takes a failure back", async ({
  page,
}) => {
  const marked: OpsReply<"/api/clients/{id}/pieces"> = {
    ...PIECES,
    pieces: PIECES.pieces.map((piece) =>
      piece.piece_code === LIVE
        ? { ...piece, failed_at: "2026-11-15T06:30:00.000Z", failure_reason: "Shedding" }
        : piece,
    ),
  };
  const takenBack = {
    ...marked,
    pieces: marked.pieces.map((piece) =>
      piece.piece_code === FAILED ? { ...piece, failed_at: null, failure_reason: null } : piece,
    ),
  };
  const pieces = keeping(PIECES);
  const sent: unknown[] = [];
  let undone = "";
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await openClient(page, `/clients/${CLIENT.id}/pieces`, {
    [READ_PIECES]: pieces.read,
    "POST /api/clients/{id}/pieces/{code}/failure": async (route) => {
      sent.push(route.request().postDataJSON());
      await held;
      await pieces.to(marked)(route);
    },
    "DELETE /api/clients/{id}/pieces/{code}/failure": async (route) => {
      undone = new URL(route.request().url()).pathname;
      await pieces.to(takenBack, empty())(route);
    },
  });

  // Drawn as its icon in its row's own class, which fits it to its content, it is still a square.
  const markIt = page.getByRole("button", { name: copy.markLabel(LIVE) });
  const square = await markIt.boundingBox();
  if (square === null) throw new Error("Mark failed is not drawn");
  expect(square.width).toBeGreaterThanOrEqual(square.height - 1);
  await markIt.click();
  const drawer = page.getByRole("dialog", { name: copy.title(LIVE) });
  const mark = drawer.getByRole("button", { name: copy.mark, exact: true });
  // With no reason picked it goes to the box and sends nothing; the day starts at today.
  await mark.click();
  await expect(drawer.getByLabel(copy.reason)).toBeFocused();
  await expect(drawer.getByLabel(copy.reason)).toHaveAttribute("aria-invalid", "true");
  expect(sent).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByLabel(copy.reason).selectOption("shedding");
  await mark.click();
  await expect
    .poll(() => sent)
    .toEqual([{ failure_reason: "shedding", failed_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
  // It cannot be left until it is answered.
  await expect(drawer.getByRole("button", { name: opsCopy.CLOSE })).toHaveCount(0);
  release();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: LIVE })).toContainText("Shedding");

  await page.getByRole("button", { name: copy.undoLabel(FAILED) }).click();
  await expect.poll(() => undone).toBe(`/api/clients/${CLIENT.id}/pieces/${FAILED}/failure`);
});

test("closes a guarantee claim with its hair system at fault, why from the job sheet’s list", async ({ page }) => {
  const claim = "99000000-0000-4000-8000-000000000041";
  const board: OpsReply<"/api/tasks"> = {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: [],
    groups: [
      {
        group: "fit_guarantee_claim",
        count: 1,
        ...CLOSABLE,
        tasks: [
          {
            id: claim,
            person: { id: CLIENT.id, name: CLIENT.name },
            facts: {
              group: "fit_guarantee_claim",
              reference: "MM-ISS-0041",
              fitted_on: "2026-11-14",
              sign_off: "signed",
              conversation_id: null,
              photos: 0,
              references: ["MM-ISS-0041"],
            },
            detail: "The edges lift at the front.",
            since: "2026-11-16T06:00:00.000Z",
            due: "2026-11-18T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  };
  const closed: unknown[] = [];
  await open(page, board, NO_ALERTS, {
    [`GET /api/clients/${CLIENT.id}/pieces`]: json(PIECES),
    "POST /api/tasks/{group}/{id}/close": async (route) => {
      closed.push(route.request().postDataJSON());
      await empty()(route);
    },
  });
  const drawer = await detail(page, CLIENT.name);
  const words = opsCopy.tasks.close.guaranteeClaim;
  await drawer.getByRole("button", { name: words.open }).click();
  await closing(page).getByLabel(words.label).fill("Refit booked for Thursday.");
  const fault = closing(page).getByLabel(opsCopy.clients.atFault.label);
  // No is where it starts, so nothing is marked failed unless Care say so.
  await expect(fault).toHaveValue("");
  const widthOf = async (box: Locator) => (await box.boundingBox())?.width;
  expect(await widthOf(fault), "the boxes of one form, as wide as each other").toBe(
    await widthOf(closing(page).getByLabel(words.label)),
  );
  await fault.selectOption("edges_lifting");
  await closing(page).getByRole("button", { name: opsCopy.tasks.close.confirm }).click();
  await expect.poll(() => closed).toEqual([{ reason: "Refit booked for Thursday.", failure_reason: "edges_lifting" }]);
});
