// What a technician asks of ops, and what ops owe them, on Tasks (docs/decisions/0378-tools-and-kits.md).

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, json, type OpsReply } from "./fixtures.ts";
import { CLOSABLE, detail, keptBoard, kindsListed, NO_ALERTS, open, PLAIN, row } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { KITS, NO_ITEMS, THEIR_ITEMS } from "./fixtures/kits.ts";
import { FAIZAN, IMRAN } from "./technicians-fixtures.ts";
import { kits } from "../../apps/ops/src/content/kits.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { yesNow } from "./question.ts";

// A technician's asks of ops from the phone (docs/decisions/0249-schedule-kit-and-me.md): items sent or declined from
// the task's own drawer (docs/decisions/0378-tools-and-kits.md).
test("lists a technician's asks, for items and to move a visit, and declines the items with why", async ({ page }) => {
  const technician = "88000000-0000-4000-8000-000000000005";
  const kitAsk = "97000000-0000-4000-8000-000000000011";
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
        group: "reschedule_request",
        count: 1,
        ...CLOSABLE,
        tasks: [
          {
            id: "97000000-0000-4000-8000-000000000012",
            person: { id: "22000000-0000-4000-8000-000000000021", name: "Rohit Malhotra" },
            facts: {
              group: "reschedule_request",
              kind: "service",
              starts_at: "2027-09-22T05:00:00.000Z",
              technician: "Imran Qureshi",
              reason: "running_late",
            },
            detail: "running_late Imran Qureshi",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-21T10:00:00.000Z",
            owner: null,
          },
        ],
      },
      {
        group: "kit_request",
        count: 1,
        ...PLAIN,
        tasks: [
          {
            id: kitAsk,
            person: null,
            facts: {
              group: "kit_request",
              technician_id: technician,
              technician: "Sameer Bhatt",
              reason: "used_extra",
              note: "Two long refits",
              items: [
                {
                  code: "solvent",
                  name: "Solvent",
                  unit: "ml",
                  sku: "bottle",
                  sku_size: 100,
                  quantity: 200,
                  held: 40,
                  in_warehouse: 500,
                },
              ],
            },
            detail: "Sameer Bhatt",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-22T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  };
  const declined: unknown[] = [];
  const kept = keptBoard(board);
  await open(page, board, NO_ALERTS, {
    "GET /api/tasks": kept.read,
    "POST /api/technicians/{id}/kit/requests/{request}/decline": async (route) => {
      declined.push({ url: new URL(route.request().url()).pathname, body: route.request().postDataJSON() as unknown });
      await kept.gone(json({ ...NO_ITEMS, has_kit: true }))(route);
    },
  });
  await expect
    .poll(() => kindsListed(page))
    .toEqual([opsCopy.tasks.groups.kit_request, opsCopy.tasks.groups.reschedule_request].sort());
  await expect(row(page, "Rohit Malhotra")).toContainText(
    `${opsCopy.tasks.subs.rescheduleReasons.running_late} · Imran Qureshi`,
  );
  await expect(row(page, "Sameer Bhatt")).toContainText("Solvent 2 bottles");
  expect(await axeViolations(page)).toEqual([]);
  // The board finds a technician by name, as "Who" lists them, and then lets the rest back.
  const search = page
    .getByRole("search", { name: opsCopy.tasks.filters.label })
    .getByRole("searchbox", { name: opsCopy.tasks.filters.search });
  await search.fill("sameer");
  await expect.poll(() => kindsListed(page)).toEqual([opsCopy.tasks.groups.kit_request]);
  await search.fill("");

  const drawer = await detail(page, "Sameer Bhatt");
  // A technician's ask names who it is about as a technician, where a client's names a client.
  await expect(drawer.getByText(opsCopy.tasks.about.technician, { exact: true })).toBeVisible();
  await expect(drawer.getByText(opsCopy.tasks.about.client, { exact: true })).toHaveCount(0);
  await expect(drawer).toContainText("Used extra: Two long refits");
  // What they asked for, what their kit has left and what the warehouse holds.
  await expect(drawer.getByRole("row", { name: /^Solvent/ })).toHaveText("Solvent2 bottles40 ml5 bottles");
  const decline = drawer.getByRole("button", { name: kits.decline.open });
  await decline.click();
  const why = page.getByRole("dialog", { name: kits.decline.title });
  await expect(why.getByLabel(kits.decline.reason)).toBeFocused();
  await why.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(decline).toBeFocused();
  await decline.click();
  await why.getByRole("button", { name: kits.decline.confirm }).click();
  await expect(why.getByLabel(kits.decline.reason)).toBeFocused();
  expect(declined).toEqual([]);
  await why.getByLabel(kits.decline.reason).fill("You have enough for the week");
  await why.getByRole("button", { name: kits.decline.confirm }).click();
  await expect
    .poll(() => declined)
    .toEqual([
      {
        url: `/api/technicians/${technician}/kit/requests/${kitAsk}/decline`,
        body: { reason: "You have enough for the week" },
      },
    ]);
});

const asked = THEIR_ITEMS.request;

/** Imran's request alone on the board, with what the warehouse holds of each item, for those who see it. */
const requested = (inWarehouse: number | null): OpsReply<"/api/tasks"> => ({
  overdue: 0,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: [],
  groups: [
    {
      group: "kit_request",
      count: 1,
      ...PLAIN,
      tasks: [
        {
          id: asked.id,
          person: null,
          facts: {
            group: "kit_request",
            technician_id: IMRAN,
            technician: "Imran Qureshi",
            reason: asked.reason,
            note: asked.note,
            items: asked.items.map((item) => ({ ...item, in_warehouse: inWarehouse })),
          },
          detail: "Imran Qureshi",
          since: "2027-09-21T06:00:00.000Z",
          due: "2027-09-22T06:00:00.000Z",
          owner: null,
        },
      ],
    },
  ],
});

// One city's staff do not read what the warehouse, every city's, holds.
test("leaves out what the warehouse holds for those who do not see it", async ({ page }) => {
  await open(page, requested(null));
  const drawer = await detail(page, "Imran Qureshi");
  await expect(drawer.getByRole("row", { name: /^Solvent/ })).toHaveText("Solvent2 bottles0 bottles");
  await expect(drawer.getByRole("columnheader", { name: kits.tab.columns.warehouse })).toHaveCount(0);
});

test("sends the items a technician asked for from the task, less what the warehouse has not got", async ({ page }) => {
  const board = requested(300);
  const sentOff = json({ ...THEIR_ITEMS, request: null });
  const { read, write } = changedBy(board, { ...board, groups: [] }, sentOff);
  await open(page, board, NO_ALERTS, {
    "GET /api/tasks": read,
    "GET /api/kit-templates": json(KITS),
    "GET /api/technicians/{id}/kit": json(THEIR_ITEMS),
    "POST /api/technicians/{id}/kit/deliveries": write,
  });
  const drawer = await detail(page, "Imran Qureshi");
  await drawer.getByRole("button", { name: kits.tab.send }).click();
  const sending = page.getByRole("dialog", { name: kits.send.title("Imran Qureshi") });
  await expect(sending.getByText(kits.send.toSend(6))).toBeVisible();
  await expect(sending.getByLabel(kits.send.from)).toBeFocused();
  const sent = page.waitForRequest((request) => request.url().endsWith("/kit/deliveries"));
  await sending.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  expect((await sent).postDataJSON()).toMatchObject({ kind: "items", request_id: asked.id, from: "central" });
});

test("lists items missing and a kit to issue, each settled on the technician's Kit tab", async ({ page }) => {
  const at = { since: "2027-09-21T06:00:00.000Z", due: "2027-09-22T06:00:00.000Z", owner: null, detail: "" };
  const task = { id: IMRAN, person: null, ...at };
  await open(page, {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: [],
    groups: [
      {
        group: "items_missing",
        count: 1,
        ...PLAIN,
        tasks: [
          {
            ...task,
            facts: {
              group: "items_missing",
              technician: "Imran Qureshi",
              items: [
                { name: "Hair dryer", unit: "piece", sku: "piece", sku_size: 1, quantity: 1, label: "T-0006" },
                { name: "Solvent", unit: "ml", sku: "bottle", sku_size: 100, quantity: 200, label: null },
              ],
            },
          },
        ],
      },
      {
        group: "kit_to_issue",
        count: 1,
        ...PLAIN,
        tasks: [{ ...task, id: FAIZAN, facts: { group: "kit_to_issue", technician: "Faizan Ali" } }],
      },
    ],
  });
  await expect(row(page, "Imran Qureshi")).toContainText("Hair dryer T-0006, Solvent 2 bottles");
  await expect(row(page, "Faizan Ali")).toContainText(opsCopy.tasks.groups.kit_to_issue);
  await expect(row(page, "Imran Qureshi").getByRole("link", { name: /^Settle in Technicians/ })).toHaveAttribute(
    "href",
    `/technicians/${IMRAN}/kit`,
  );
  await expect(row(page, "Faizan Ali").getByRole("link", { name: /^Issue in Technicians/ })).toHaveAttribute(
    "href",
    `/technicians/${FAIZAN}/kit`,
  );
});
