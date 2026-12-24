// A flow added from the list of flows (docs/decisions/0436-flows-as-data.md): empty with what starts it, or a copy of
// another. Every flow and link is made up.

import { expect, test } from "../support.ts";
import { answer, fails, json } from "./fixtures.ts";
import { AFTER_THE_DEMO, FLOWS } from "./fixtures/flows.ts";
import { holding } from "./fixtures/whoami.ts";
import { making as words, startWords } from "../../apps/ops/src/content/flow-making.ts";
import { flows as list, MESSAGES } from "../../apps/ops/src/content/flows.ts";
import type { Page, Route } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const drawerOf = (page: Page) => page.getByRole("dialog", { name: words.add });

async function open(page: Page, replies: Record<string, (route: Route) => Promise<void>>): Promise<void> {
  await answer(page, {
    "GET /api/flows": json(FLOWS),
    "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }),
    ...replies,
  });
  await page.goto("/settings/flows");
  await button(page, words.add).click();
}

test("adds an empty flow with what starts it, asking for each thing missing, and opens it", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, {
    "POST /api/flows": (route) => {
      sent.push(route.request().postDataJSON());
      return json({ flow: AFTER_THE_DEMO }, 201)(route);
    },
  });
  const drawer = drawerOf(page);
  const add = drawer.getByRole("button", { name: words.add, exact: true });
  await add.click();
  await expect(drawer).toContainText(words.errors.name);
  await drawer.getByLabel(words.name).fill("Second look");
  const find = drawer.getByPlaceholder(startWords.find);
  // The two boxes with a list of the browser's have options of their own.
  const starts = drawer.getByRole("listbox", { name: startWords.find }).getByRole("option");
  await find.click();
  await expect(starts).toHaveCount(32);
  // Enter with nothing typed and none moved to chooses none.
  await find.press("Enter");
  await expect(find).toHaveValue("");
  await expect(starts).toHaveCount(32);
  await add.click();
  await expect(drawer).toContainText(words.errors.starts);
  await expect(starts).toHaveCount(0);
  expect(sent).toEqual([]);
  await find.fill("demo");
  await starts.filter({ hasText: "A demo is done" }).click();
  await expect(drawer).toContainText(startWords.too([AFTER_THE_DEMO.name]));
  await add.click();
  await expect(page).toHaveURL(/\/settings\/flows\/after$/);
  await expect(page.getByText(words.added)).toBeVisible();
  expect(sent).toEqual([
    { name: "Second look", starts: [{ event: "demo_done", often: "once_a_subject" }], only_for: [] },
  ]);
});

test("copies a flow with a name for each of its messages, and says a name is taken", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, {
    "POST /api/flows/{id}/copy": (route) => {
      sent.push(route.request().postDataJSON());
      return fails(409, "name_taken")(route);
    },
  });
  const drawer = drawerOf(page);
  await drawer.getByLabel(words.name).fill("Recall");
  await drawer.getByLabel(words.from).selectOption(AFTER_THE_DEMO.name);
  await expect(drawer.getByPlaceholder(startWords.find)).toHaveCount(0);
  await drawer.getByRole("button", { name: words.add, exact: true }).click();
  await expect(drawer).toContainText(words.errors.name_taken);
  const names = { follow_up: MESSAGES["after.follow_up"], last_nudge: MESSAGES["after.last_nudge"] };
  expect(names.last_nudge).toBeDefined();
  expect(sent).toEqual([{ name: "Recall", names }]);
});

test("offers no way to add a flow to one who may only look", async ({ page }) => {
  await answer(page, {
    "GET /api/whoami": holding("care_manager"),
    "GET /api/flows": json(FLOWS),
  });
  await page.goto("/settings/flows");
  await expect(page.getByRole("heading", { name: list.title }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: AFTER_THE_DEMO.name })).toBeVisible();
  await expect(button(page, words.add)).toHaveCount(0);
});
