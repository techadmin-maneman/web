import { dayMonth, fullDate, listMonth, weekdayName, yearInIndia } from "../../packages/web-kit/dates.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fittedClient } from "./fitted.ts";
import { CHANGE_SHEET } from "./picking.ts";
import { logIn } from "./signed-in.ts";
import { opensTheFile, tab } from "./fitted-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { SAID } from "../../packages/ui/words.ts";
import { holdOpen } from "./one-tap.ts";

test("Home shows a fitted client’s next visit, with the technician, and Reschedule", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  await expect(page.getByText(`${weekdayName(client.next.date)} ${dayMonth(client.next.date)}`)).toBeVisible();
  await expect(page.getByText(/^Arrives 12:00–12:30\spm · about 90\sminutes$/)).toBeVisible();
  // The next visit's card names its technician; the last visit, beneath Home's rows, names its own.
  const next = page.getByRole("region", { name: appCopy.home.next.label });
  await expect(next.getByText("Imran", { exact: true })).toBeVisible();
  await expect(page.getByText("Gurgaon 122018")).toBeVisible();
  // A service visit paid for neither ahead nor at the door: its kind is the card's label, and no money line.
  await expect(next).not.toContainText(appCopy.VISIT_TYPES.service);
  await expect(next).not.toContainText(appCopy.home.next.paid);
  await expect(next).not.toContainText(appCopy.home.next.free);
  // Home's one prompt: this client has given no address, which comes before the replacement falling due.
  await expect(page.getByRole("link", { name: appCopy.home.prompt.addAddress })).toHaveAttribute(
    "href",
    "/profile/address",
  );
  await expect(page.getByText(appCopy.home.prompt.addAddress)).toBeVisible();
  // Self-serve booking is on locally, so Reschedule opens the move sheet (C7; e2e/app/changes.e2e.ts moves one).
  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  await expect(page.getByRole("dialog", { name: CHANGE_SHEET })).toBeVisible();
});

test("Visits lists what is coming and what is done, and a past visit opens with its photographs", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await tab(page, "Visits").click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.visits })).toBeVisible();
  await expect(page.getByText(/day · 12:00–12:30\spm · Imran$/)).toBeVisible();
  // With a visit booked, Visits offers no other beside it.
  await expect(page.getByRole("button", { name: appCopy.home.next.book })).toHaveCount(0);

  // Every visit opens its own page: the one coming, under Upcoming, then the three done, under Past.
  const visits = page.getByRole("main").getByRole("link");
  await expect(visits).toHaveCount(1);
  await expect(visits.nth(0)).toContainText(appCopy.VISIT_TYPES.service);
  await expect(visits.nth(0)).toContainText(/day · 12:00–12:30\spm · Imran/);
  // The switch is drawn inside its track, as the design draws it, and answers a tap the control's 44 px tall.
  const past = page.getByRole("radio", { name: appCopy.visits.past });
  const box = await past.boundingBox();
  const middle = { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
  const hit = await page.evaluate(
    ({ x, y }) => [y - 21, y + 21].map((edge) => document.elementFromPoint(x, edge)?.getAttribute("role") ?? null),
    middle,
  );
  expect(hit).toEqual(["radio", "radio"]);
  await past.click();
  await expect(visits).toHaveCount(3);
  // Each by its full date, over what it was and who did it.
  await expect(visits.nth(0)).toContainText(`${fullDate(client.service.date)}Service visit · Imran`);
  await expect(visits.nth(1)).toContainText(`${fullDate(client.firstFit.date)}First fit · Imran`);
  await expect(visits.nth(2)).toContainText(`${fullDate(client.consultation.date)}Demo · Imran`);

  await visits.nth(0).click();
  await expect(page.getByRole("heading", { level: 1, name: fullDate(client.service.date) })).toBeVisible();
  await expect(page.getByText("Imran Qureshi")).toBeVisible();
  await expect(page.getByText("85 minutes")).toBeVisible();
  // The visit's "What was done": the checklist the technician ticked, from their phone.
  await expect(page.getByRole("region", { name: appCopy.visits.detail.done }).getByRole("listitem")).toHaveText([
    "Hair patch removed",
    "Scalp cleaned",
    "Hair patch cleaned",
  ]);
  // The row shows the thumbnail the technician's phone made, not the whole photograph (ADR 0093).
  const front = page.getByRole("button", { name: `Front, after the visit, ${fullDate(client.service.date)}` });
  await expect.poll(() => front.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(300);
  await page.getByRole("link", { name: appCopy.profile.back, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.visits })).toBeVisible();

  // The visit coming opens too, as Home's card, with the ways to change it.
  await visits.nth(0).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.VISIT_TYPES.service })).toBeVisible();
  await expect(page.getByText(/^Arrives 12:00–12:30\spm · about 90\sminutes$/)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.home.reschedule })).toBeVisible();

  // With self-serve booking on, the note is kept on the visit for the technician, not sent to WhatsApp.
  await page.getByRole("button", { name: appCopy.home.note }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox", { name: appCopy.note.label }).fill("The lift is out");
  // Two taps, the second inside the first's round trip, save it once (e2e/app/one-tap.ts).
  const held = await holdOpen(page, "**/api/appointments/*/note");
  const save = sheet.locator("button[type=submit]");
  await save.click();
  await save.click({ force: true });
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: SAID.saved })).toBeVisible();
  expect(held.asked()).toBe(1);

  // And shown back: on the card, and in the sheet when it opens again.
  await expect(page.getByText("Your note: “The lift is out”")).toBeVisible();
  await page.getByRole("button", { name: appCopy.home.note }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: /^Your note for / })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue("The lift is out");
});

// A dropped signal unmounted the note sheet and its words, and Back left the page under it.
test("an open note sheet keeps its words through a dropped signal, and Back closes it on the page", async ({
  page,
}) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await tab(page, "Visits").click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.visits })).toBeVisible();
  await page.getByRole("main").getByRole("link").first().click();
  const visitPage = page.getByRole("heading", { level: 1, name: appCopy.VISIT_TYPES.service });
  await expect(visitPage).toBeVisible();
  const onThePage = await page.evaluate(() => window.history.state as unknown);

  await page.getByRole("button", { name: appCopy.home.note }).click();
  const sheet = page.getByRole("dialog");
  const note = sheet.getByRole("textbox", { name: appCopy.note.label });
  const save = sheet.getByRole("button", { name: appCopy.note.save });
  await note.fill("The lift is out");
  await page.context().setOffline(true);
  await expect(sheet.getByText(appCopy.note.offline)).toBeVisible();
  await expect(note).toHaveValue("The lift is out");
  await expect(save).toBeDisabled();
  await page.context().setOffline(false);
  await expect(save).toBeEnabled();

  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(visitPage).toBeVisible();

  // Closed by its own button, the sheet leaves nothing behind in the history: Back goes to the list.
  await page.getByRole("button", { name: appCopy.home.note }).click();
  await sheet.getByRole("button", { name: appCopy.booking.close }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.history.state as unknown)).toEqual(onThePage);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.visits })).toBeVisible();
});

// A visit that is not this client's, or a payment, says so rather than offering to try again for ever.
test("a visit or a payment that is not the client’s says it could not be found", async ({ page }) => {
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const nobody = "00000000-0000-4000-8000-000000000000";
  await page.goto(`/visits/${nobody}`);
  await expect(page.getByRole("alert")).toContainText(appCopy.visits.notFound);
  await expect(page.getByRole("button", { name: appCopy.errors.retry })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: appCopy.visits.detail.back }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.visits })).toBeVisible();
  await page.goto(`/payments/${nobody}`);
  await expect(page.getByRole("alert")).toContainText(appCopy.payments.notFound);
});

// Home as the API gives it: a visit FSM has not closed stays, saying where it stands, and nothing is booked in its
// place; the credit tile, and each prompt in its own words. The API's answers are altered on
// their way, since the shared client has none of these.
test("Home keeps a visit done but not yet closed, and shows the credit tile and the prompt the API gives", async ({
  page,
}) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  // Read by the page, whose app.localhost only the browser resolves.
  const read = (path: string) =>
    page.evaluate(async (url) => (await fetch(url)).json() as Promise<Record<string, unknown>>, path);
  const [me, visits] = [await read("/api/me"), await read("/api/visits")];
  let prompt: object = { kind: "replacement_due", month: client.piece.due.slice(0, 7), tier: null };
  let invoice: object | null = null;
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        ...me,
        next_visit: { ...(me.next_visit as object), stage: "done" },
        credits: { visits: 2, earliest_expiry: "2028-01-03T00:00:00.000Z", expiring_visits: 1 },
        prompt,
        invoice,
      },
    }),
  );
  const upcoming = (visits.upcoming as object[]).map((visit) => ({ ...visit, stage: "done" }));
  await page.route("**/api/visits", (route) => route.fulfill({ json: { ...visits, upcoming } }));
  await page.reload();
  // Done but not yet closed: the card says so, with nothing left to change.
  await expect(page.getByText(appCopy.live.done)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.home.reschedule })).toHaveCount(0);
  await expect(page.getByRole("button", { name: appCopy.home.note })).toHaveCount(0);
  await expect(page.getByText("2 free service visits")).toBeVisible();
  await expect(page.getByText("1 to use by 3 Jan 2028")).toBeVisible();
  const month = listMonth(client.piece.due.slice(0, 7), yearInIndia(Date.now()));
  await expect(page.getByText(`Your replacement is due in ${month}.`)).toBeVisible();
  // The API prompts the replacement only once its month may be booked, so the prompt always offers it, beside the
  // app's own page on what a replacement involves.
  await expect(page.getByRole("link", { name: appCopy.home.prompt.involves })).toHaveAttribute("href", "/hair-patch");
  await expect(page.getByRole("button", { name: appCopy.home.prompt.bookReplacement })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await tab(page, "Visits").click();
  await expect(page.getByText(/day · Done · Imran$/)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.home.next.book })).toHaveCount(0);

  // An invoice just issued is a line of its own, beneath whichever prompt leads.
  prompt = { kind: "address" };
  invoice = { visit_id: client.service.id, date: client.service.date, type: "service" };
  await tab(page, "Home").click();
  await page.reload();
  await expect(page.getByText(appCopy.home.prompt.addAddress)).toBeVisible();
  const invoiceFor = appCopy.home.prompt.invoiceFor("Service visit", plainDay(client.service.date));
  await expect(page.getByText(invoiceFor)).toBeVisible();
  // The line's kept-whole spaces matched as any space, as a button's name may give them.
  const opens = page.getByRole("button", {
    name: new RegExp(`^${appCopy.home.prompt.invoiceReady}, ${invoiceFor.replaceAll(" ", "\\s")}`),
  });
  // One that will not open is said on Home, and no longer once it opens.
  const file = `**/api/documents/${client.service.id}`;
  await page.route(file, (route) =>
    route.fulfill({ status: 409, json: { error: { code: "not_ready", request_id: "test" } } }),
  );
  await opens.click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.payments.notOpened);
  expect(await axeViolations(page)).toEqual([]);
  await page.unroute(file);
  expect(await opensTheFile(page, opens)).toMatch(/\.pdf$/);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// The client's own record, above their visits: a client's history belongs in
// the app as well as the console. The replacement is a month and never a day, because the day is
// worked out afresh from FSM on every sync (ADR 0059).
test("Visits heads the client’s own record with the month their replacement falls due", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await tab(page, "Visits").click();
  await page.getByRole("radio", { name: appCopy.visits.past }).click();

  const record = page.getByRole("region", { name: appCopy.visits.record.label });
  const month = listMonth(client.piece.due.slice(0, 7), yearInIndia(Date.now()));
  await expect(record.getByText(`Your replacement is due in ${month}.`)).toBeVisible();
  // Never the day, however the month is written.
  await expect(record).not.toContainText(fullDate(client.piece.due));

  const fact = (label: string) =>
    record
      .getByRole("term")
      .filter({ hasText: new RegExp(`^${label}$`) })
      .locator("+ dd");
  await expect(fact("First fit")).toHaveText(fullDate(client.firstFit.date));
  await expect(fact("Service visits")).toHaveText("1");
  // A true nought, written as one: this client has bought no replacement.
  await expect(fact("Replacements")).toHaveText("0");
  await expect(fact("Total paid")).toContainText("Rs. 32,000");
});
