// The page a message's own link opens, /stop: one tap stops the messages the link names, and a link that no longer works
// says how else to stop them.

import { expect, test, visit } from "./support.ts";
import * as siteCopy from "../site/src/content/site.ts";

test("/stop stops the messages its link names in one tap, and forgets the link", async ({ page }) => {
  const sent: unknown[] = [];
  await page.route("**/api/stop", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { purpose: "whatsapp_launches" } });
  });
  await visit(page, "/stop#the-token");
  await page.getByRole("button", { name: siteCopy.stopMessages.ask.button }).click();

  await expect(page.getByRole("heading", { name: siteCopy.stopMessages.done.title })).toBeFocused();
  await expect(page.getByText(siteCopy.stopMessages.done.whatsapp_launches)).toBeVisible();
  expect(sent).toEqual([{ token: "the-token" }]);
  expect(new URL(page.url()).hash).toBe("");
});

test("/stop shows it is stopping them, and a second tap sends nothing", async ({ page }) => {
  let sent = 0;
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route("**/api/stop", async (route) => {
    sent += 1;
    await held;
    await route.fulfill({ json: { purpose: "whatsapp_launches" } });
  });
  await visit(page, "/stop#the-token");
  const stop = page.getByRole("button", { name: siteCopy.stopMessages.ask.button });
  const before = await stop.boundingBox();
  await stop.click();
  await expect(stop).toHaveAttribute("aria-busy", "true");
  await expect(stop.locator("[class*='spinner']")).toBeVisible();
  expect(await stop.boundingBox()).toEqual(before);
  await stop.click({ force: true });
  answer(undefined);
  await expect(page.getByRole("heading", { name: siteCopy.stopMessages.done.title })).toBeFocused();
  expect(sent).toBe(1);
});

test("/stop says a refused or missing link no longer works, and how else to stop", async ({ page }) => {
  await page.route("**/api/stop", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "not_found", request_id: "r" } } }),
  );
  await visit(page, "/stop#forged");
  await page.getByRole("button", { name: siteCopy.stopMessages.ask.button }).click();
  await expect(page.getByRole("heading", { name: siteCopy.stopMessages.expired.title })).toBeVisible();

  await visit(page, "/stop");
  await expect(page.getByRole("heading", { name: siteCopy.stopMessages.expired.title })).toBeVisible();
  await expect(page.getByRole("link", { name: siteCopy.whatsapp.display, exact: true })).toHaveAttribute(
    "href",
    "https://wa.me/919034572990",
  );
});
