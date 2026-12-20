// Chats in Closed and All leave out a client we have only written to, until "Show chats with only our messages too" is
// ticked; the views waiting on someone never held them, and draw no box (src/domain/care/inbox.ts). Names made up.
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { expect, test } from "../support.ts";
import { answer, json, signedInLocally } from "./fixtures.ts";
import { ARJUN, automatic, chats, threadOf, wrote, type Conversation } from "./fixtures/chats.ts";

const WROTE: Conversation = { ...ARJUN, state: "closed", waiting_since: null, reply_by: null };
const OURS: Conversation = {
  ...WROTE,
  id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d90",
  person: { id: "11111111-1111-4111-8111-111111111112", name: "Vivek Nair" },
  mobile: "+919810000002",
  never_wrote: true,
  last_line: "Hi Vivek, you’re booked.",
};

test("Closed leaves out chats with only our messages until they are asked for", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/conversations") asked.push(url.searchParams.get("ours") ?? "");
  });
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon"]),
    "GET /api/conversations": (route) => {
      const ours = new URL(route.request().url()).searchParams.get("ours") === "include";
      return json({ ...chats(ours ? [WROTE, OURS] : [WROTE]), next_cursor: null })(route);
    },
    "GET /api/conversations/{id}": (route) =>
      route.request().url().includes(OURS.id)
        ? json(threadOf(OURS, [automatic(OURS.last_message_at, "consultation_confirmation", OURS.last_line)]))(route)
        : json(threadOf(WROTE, [wrote(WROTE.last_message_at, WROTE.last_line ?? "")]))(route),
  });
  await page.goto("/messages");
  const ours = page.getByRole("checkbox", { name: copy.ours });
  const person = (name: string) => page.getByRole("main").getByText(name, { exact: true });
  await expect(person("Arjun Mehta").first()).toBeVisible();
  await expect(ours).toHaveCount(0);

  await page.getByRole("radio", { name: new RegExp(`^${copy.views.closed}`) }).click();
  await expect(ours).not.toBeChecked();
  await expect(person("Vivek Nair")).toHaveCount(0);
  await ours.check();
  await expect(person("Vivek Nair").first()).toBeVisible();
  expect(asked.at(-1)).toBe("include");

  await page.getByRole("radio", { name: new RegExp(`^${copy.views.all}`) }).click();
  await expect(ours).toBeChecked();
  await expect(person("Vivek Nair").first()).toBeVisible();
  await page.getByRole("radio", { name: new RegExp(`^${copy.views.open}`) }).click();
  await expect(ours).toHaveCount(0);
});
