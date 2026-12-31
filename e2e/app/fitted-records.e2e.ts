import type { Locator } from "@playwright/test";
import { fullDate, fullMonth } from "../../packages/web-kit/dates.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { assertInContract } from "../contract.ts";
import { expect, expectUsage, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { labelsKeepTheirLine } from "../holds.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";
import { opensTheFile, tab } from "./fitted-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { PRICE } from "../prices.ts";

// The invoice appears beside the visit, and a free visit says so
// rather than promising a document that will never come (ADR 0056).
test("a past visit carries its own invoice, or says why there is none", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();

  await page.goto(`/visits/${client.service.id}`);
  // The whole accessible name, so a screen reader is told the document leaves the app.
  const invoice = page.getByRole("button", { name: "Tax invoice PDF, opens in a new tab", exact: true });
  await expect(invoice).toBeVisible();
  // It opens in a tab of its own once the API has given the file (packages/web-kit/documents.ts).
  expect(await opensTheFile(page, invoice)).toMatch(/\.pdf$/);

  // The first fit is billed, and its invoice has not been raised in the sixty days since: "within the hour" is
  // no longer true of it, so the client is told it is late and how to ask for it.
  await page.goto(`/visits/${client.firstFit.id}`);
  await expect(page.getByText(appCopy.visits.detail.invoice.late)).toBeVisible();
  await expect(page.getByRole("link", { name: appCopy.visits.detail.invoice.message })).toHaveAttribute(
    "href",
    new RegExp(encodeURIComponent("Please send me the invoice for my first fit on")),
  );
  await expect(page.getByRole("link", { name: appCopy.visits.detail.invoice.open })).toHaveCount(0);

  // The consultation was free, so no invoice will ever exist.
  await page.goto(`/visits/${client.consultation.id}`);
  const free = page.getByText(appCopy.visits.detail.invoice.free);
  await expect(free).toBeVisible();
  // Its words stand clear of the rule between them and the facts.
  const clear = await free.evaluate((line) => {
    const holder = line.parentElement;
    if (holder === null) throw new Error("the line stands in nothing");
    return line.getBoundingClientRect().top - holder.getBoundingClientRect().top - holder.clientTop;
  });
  expect(clear).toBeGreaterThanOrEqual(16);
});

test("a visit to come offers itself to the client’s calendar, at its time; one done does not", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  await page.goto(`/visits/${client.next.id}`);
  const google = new URL((await page.getByRole("link", { name: appCopy.calendar.google }).getAttribute("href")) ?? "");
  // Noon, for its ninety minutes.
  const [start, end] = [new Date(`${client.next.date}T06:30:00.000Z`), new Date(`${client.next.date}T08:00:00.000Z`)];
  const stamp = (instant: Date) => instant.toISOString().replace(/[-:]|\.\d{3}/g, "");
  expect(Object.fromEntries(google.searchParams)).toMatchObject({
    text: "Mane Man: Service visit",
    dates: `${stamp(start)}/${stamp(end)}`,
    details: "Arriving 12–12:30 pm, with Imran.",
  });
  const file = page.getByRole("link", { name: appCopy.calendar.file });
  const ics = decodeURIComponent((await file.getAttribute("href"))?.split(",")[1] ?? "");
  expect(ics).toContain(`UID:${client.next.id}@maneman.in`);
  await labelsKeepTheirLine(page, [page.getByRole("link", { name: appCopy.calendar.google }), file]);

  await page.goto(`/visits/${client.service.id}`);
  await expect(page.getByRole("button", { name: "Tax invoice PDF, opens in a new tab", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: appCopy.calendar.google })).toHaveCount(0);
});

test("Photos: before and after at the top, every visit, and a photograph saved to the phone", async ({
  page,
  usage,
}) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await tab(page, "Photos").click();
  await expect(page.getByText(appCopy.photos.private, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: appCopy.photos.everyVisit })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: fullDate(client.service.date) })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: fullDate(client.firstFit.date) })).toBeVisible();

  // A row shows the small copy the technician's phone made, and a photograph with none, as from FSM, shows itself.
  const cell = (angle: string) =>
    page.getByRole("button", { name: `${angle}, after the visit, ${fullDate(client.service.date)}` }).locator("img");
  await expect(cell("Front")).toHaveAttribute("src", /\/api\/photos\/small\//);
  await expect(cell("Hairline")).toHaveAttribute("src", /\/api\/photos\/file\//);
  await expect.poll(() => cell("Front").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(300);

  await page.getByRole("button", { name: `Front, after the visit, ${fullDate(client.service.date)}` }).click();
  const sheet = page.getByRole("dialog", { name: `Front · ${fullDate(client.service.date)}` });
  // Opened, it is the whole photograph.
  await expect(sheet.locator("img")).toHaveAttribute("src", /\/api\/photos\/file\//);
  await expect.poll(() => sheet.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(600);
  // The app cannot know whether the phone kept a photograph, so it never says one is saved.
  await expect(sheet).not.toContainText(/saved/i);
  const download = page.waitForEvent("download");
  await sheet.getByRole("link", { name: appCopy.photos.download }).click();
  expect((await download).suggestedFilename()).toBe(`mane-man-${client.service.date}-after-front.jpg`);
  await sheet.getByRole("button", { name: appCopy.booking.close }).click();
  await expect(sheet).toBeHidden();

  // Before and after opens on the first fit against the latest visit.
  const compare = page.getByRole("region", { name: appCopy.photos.compare });
  await expect(compare.getByLabel(appCopy.photos.from, { exact: true })).toHaveValue(client.firstFit.id);
  await expect(compare.getByLabel(appCopy.photos.to, { exact: true })).toHaveValue(client.service.id);

  const divider = compare.getByRole("slider", { name: appCopy.photos.divider });
  await expect(divider).toHaveValue("50");
  await divider.press("ArrowLeft");
  await expect(divider).toHaveValue("49");
  await divider.press("End");
  await expect(divider).toHaveValue("100");

  // The divider follows the finger: dragged a quarter of the way across, it stays there, give or take the handle.
  const box = await divider.locator("..").boundingBox();
  if (box === null) throw new Error("the compare has no stage");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs(Number(await divider.inputValue()) - 25)).toBeLessThanOrEqual(2);

  // The first fit has no hairline photograph: its side stays empty.
  const hairline = compare.getByRole("radio", { name: appCopy.photos.angles.hair, exact: true });
  await hairline.click();
  await expect(hairline).toBeChecked();
  await expect(compare.getByAltText(`Hairline, after the visit, ${fullDate(client.service.date)}`)).toBeVisible();
  await expect(compare.getByAltText(`Hairline, after the visit, ${fullDate(client.firstFit.date)}`)).toHaveCount(0);
  await expectUsage(usage, ["before_after_opened"]);
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true });

  test("a finger that starts on the before and after and goes up scrolls the page; one going sideways moves the divider", async ({
    page,
  }) => {
    const client = fittedClient();
    await logIn(page, client.mobile);
    await tab(page, "Photos").click();
    const divider = page
      .getByRole("region", { name: appCopy.photos.compare })
      .getByRole("slider", { name: appCopy.photos.divider });
    await expect(divider).toHaveValue("50");
    const stage = divider.locator("..");
    await stage.scrollIntoViewIfNeeded();
    const touch = await page.context().newCDPSession(page);
    const standing = async () => {
      const box = await stage.boundingBox();
      if (box === null) throw new Error("the compare has no stage");
      return box;
    };
    // A finger lands on the part of the photo in sight: scrolled, the page may hold its middle under the head.
    const inSight = async () => {
      const [photo, frame] = await Promise.all([standing(), page.getByRole("main").boundingBox()]);
      if (frame === null) throw new Error("the page has no frame");
      const top = Math.max(photo.y, frame.y);
      const bottom = Math.min(photo.y + photo.height, frame.y + frame.height);
      expect(bottom - top, "the photo is in sight").toBeGreaterThan(0);
      return { x: photo.x + photo.width / 2, y: (top + bottom) / 2 };
    };
    const drag = async (across: number, down: number) => {
      const from = await inSight();
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let step = 1; step <= 10; step += 1) {
        const at = { x: from.x + (across * step) / 10, y: from.y + (down * step) / 10 };
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [at] });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };

    // The app's frame scrolls, not the window: the picture moves up with the page.
    const before = await standing();
    await drag(0, -150);
    await expect.poll(async () => before.y - (await standing()).y).toBeGreaterThan(50);
    await expect(divider).toHaveValue("50");

    // Come to rest, the page stays there while the divider is moved.
    let last = Number.NaN;
    await expect
      .poll(async () => {
        const { y } = await standing();
        const isStill = y === last;
        last = y;
        return isStill;
      })
      .toBe(true);
    await drag(-90, 0);
    const across = 50 - (90 / before.width) * 100;
    await expect.poll(async () => Math.abs(Number(await divider.inputValue()) - across)).toBeLessThanOrEqual(3);
    expect((await standing()).y).toBe(last);
  });
});

for (const text of ["100%", "130%"])
  test(`a before and after that did not load says so on each side, clear of the handle, text at ${text}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.route("**/api/photos/file/**", (route) => route.abort());
    await logIn(page, fittedClient().mobile);
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, text);
    await tab(page, "Photos").click();
    const compare = page.getByRole("region", { name: appCopy.photos.compare });
    const said = compare.getByText(appCopy.photos.largeFailed);
    await expect(said).toHaveCount(2);
    // The words as they are drawn, line by line, against the round handle in the middle.
    const [handle, lines] = await Promise.all([
      compare.getByRole("slider").locator("xpath=preceding-sibling::*[1]").boundingBox(),
      said.evaluateAll((all) =>
        all.map((each) => {
          const words = document.createRange();
          words.selectNodeContents(each.lastChild ?? each);
          const { left, right } = words.getBoundingClientRect();
          return { left, right };
        }),
      ),
    ]);
    if (handle === null) throw new Error("the compare has no handle");
    expect(lines.filter(({ right }) => right <= handle.x)).toHaveLength(1);
    expect(lines.filter(({ left }) => left >= handle.x + handle.width)).toHaveLength(1);
    // Each side is seen on the page, which has another ground.
    const [ground, ...sides] = await said.evaluateAll((all) => {
      const behind = (from: Element | null): string => {
        const fill = from === null ? "none" : getComputedStyle(from).backgroundColor;
        return from !== null && fill.endsWith(", 0)") ? behind(from.parentElement) : fill;
      };
      return [behind(document.querySelector("main")), ...all.map(behind)];
    });
    expect(sides).toHaveLength(2);
    expect(sides).not.toContain(ground);
  });

test("a photograph opened large is as wide as its sheet, on a phone too short for the whole of it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const client = fittedClient();
  await logIn(page, client.mobile);
  await tab(page, "Photos").click();
  await page.getByRole("button", { name: `Front, after the visit, ${fullDate(client.service.date)}` }).click();
  const sheet = page.getByRole("dialog", { name: `Front · ${fullDate(client.service.date)}` });
  const widthOf = async (each: Locator) => (await each.boundingBox())?.width ?? 0;
  // The sheet's room at each side is 20 px.
  await expect.poll(async () => (await widthOf(sheet)) - (await widthOf(sheet.locator("img")))).toBe(40);
});

// A photograph's link lasts 15 minutes, and a page left open past them is read again rather than left blank.
test("a photograph whose link has run out is shown again through a fresh one", async ({ page }) => {
  const client = fittedClient();
  let refused = 0;
  // The first small copy asked for answers as a link that has run out does.
  await page.route("**/api/photos/small/**", async (route) => {
    if (refused > 0) return route.continue();
    refused += 1;
    return route.fulfill({ status: 403, body: "" });
  });
  let timelines = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/photos") timelines += 1;
  });
  await logIn(page, client.mobile);
  await tab(page, "Photos").click();

  const front = page
    .getByRole("button", { name: `Front, after the visit, ${fullDate(client.service.date)}` })
    .locator("img");
  await expect.poll(() => front.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(300);
  await expect(
    page.getByRole("button", {
      name: appCopy.photos.notLoaded(`Front, after the visit, ${fullDate(client.service.date)}`),
    }),
  ).toHaveCount(0);
  expect(refused).toBe(1);
  expect(timelines).toBeGreaterThanOrEqual(2);
});

test("Payments: one list of payments and refunds, an entry’s documents, and a document not ready", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  await page.goto("/profile/payments");
  const entries = page.getByRole("main").getByRole("link");
  await expect(entries).toHaveCount(3);
  // Whoever is paid, and however, never the technician, as the note beneath says.
  await expect(page.getByText(appCopy.payments.note)).toBeVisible();
  // By month, each under its name.
  await expect(
    page.getByRole("heading", { level: 2, name: fullMonth(client.firstFit.date.slice(0, 7)) }),
  ).toBeVisible();
  // A refund is titled a refund and reads as money coming back, never as a second charge.
  await expect(entries.nth(0)).toContainText(appCopy.payments.refund);
  await expect(entries.nth(0)).toContainText(appCopy.VISIT_TYPES.service);
  await expect(entries.nth(0)).toContainText("+ Rs. 1,000");
  await expect(entries.nth(0)).toContainText(appCopy.payments.status.created);
  await expect(entries.nth(1)).toContainText(appCopy.VISIT_TYPES.service);
  await expect(entries.nth(1)).toContainText(PRICE.service);
  await expect(entries.nth(1)).not.toContainText("incl.");
  await expect(entries.nth(1)).toContainText(appCopy.payments.status.captured);
  await expect(entries.nth(2)).toContainText(appCopy.VISIT_TYPES.first_fit);
  await expect(entries.nth(2)).toContainText(PRICE.firstFit);

  await entries.nth(1).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.VISIT_TYPES.service })).toBeVisible();
  await expect(page.getByText(PRICE.service, { exact: true })).toBeVisible();
  // No rate was recorded for this payment, so nothing is said of GST at all.
  await expect(page.getByText(/GST at/)).toHaveCount(0);
  await expect(page.getByText(appCopy.includingGst, { exact: true })).toHaveCount(0);
  await expect(page.getByText(client.reference)).toBeVisible();
  // Paid still, with the refund on its way in a line of its own.
  const fact = (name: string) => page.getByRole("term").filter({ hasText: name }).locator("+ dd");
  await expect(fact(appCopy.payments.rows.status)).toHaveText(appCopy.payments.status.captured);
  await expect(fact(appCopy.payments.refund)).toHaveText(
    `${appCopy.payments.openRefund.processing("Rs. 1,000")} · ${appCopy.payments.openRefund.late}`,
  );
  for (const name of ["Tax invoice", "Receipt"]) {
    const document = page.getByRole("button", { name: `${name} PDF, opens in a new tab`, exact: true });
    expect(await opensTheFile(page, document)).toMatch(/\.pdf$/);
  }

  await page.getByRole("link", { name: appCopy.profile.back, exact: true }).click();
  await entries.nth(2).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.VISIT_TYPES.first_fit })).toBeVisible();
  // Sixty days after the fit, its invoice is late rather than "usually ready within the hour".
  await page.getByRole("button", { name: appCopy.visits.detail.invoice.open }).click();
  await expect(page.getByText(appCopy.payments.unavailable.invoiceLate)).toBeVisible();
  await page.getByRole("button", { name: appCopy.payments.receipt }).click();
  const receipt = page.getByRole("status").filter({ hasText: appCopy.payments.unavailable.receipt });
  await expect(receipt).toBeVisible();
  await expect(receipt.getByRole("link", { name: appCopy.payments.unavailable.notify })).toHaveAttribute(
    "href",
    new RegExp(encodeURIComponent(`Please send me the receipt for first fit on ${fullDate(client.firstFit.date)}.`)),
  );

  await page.getByRole("link", { name: appCopy.profile.back, exact: true }).click();
  await entries.nth(0).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.payments.refund, exact: true })).toBeVisible();
  // Where the money goes back to, which the list no longer says.
  await expect(
    page.getByRole("term").filter({ hasText: appCopy.payments.rows.destination }).locator("+ dd"),
  ).toHaveText(appCopy.payments.refundTo.upi ?? "");
  // Begun eighteen days ago, it is past Razorpay's 5 to 7 working days, and the client is told so.
  await expect(page.getByText(appCopy.payments.lateRefund)).toBeVisible();
  await expect(page.getByRole("link", { name: appCopy.visits.detail.invoice.message })).toHaveAttribute(
    "href",
    new RegExp(encodeURIComponent("My refund for my service visit on")),
  );
  await expect(page.getByText("+ Rs. 1,000", { exact: true })).toBeVisible();
});

// After paying, the entry did not say the code the visit was booked with. No route puts a code on the seeded
// payment, so its entry is answered with one, held to the API's contract.
test("a payment made with a discount code names the code, and what it took off with its GST", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const path = `/api/payments/${client.servicePayment}`;
  // Read by the page, whose app.localhost only the browser resolves.
  const entry = await page.evaluate(async (url) => (await fetch(url)).json() as Promise<object>, path);
  const body = { ...entry, discount_code: { code: "AUDTEST", amount_off: 100_000, took_off: 118_000 } };
  assertInContract("client", "GET", path, 200, body);
  await page.route(`**${path}`, (route) => route.fulfill({ json: body }));
  await page.goto(`/payments/${client.servicePayment}`);
  await expect(page.getByRole("heading", { level: 1, name: appCopy.VISIT_TYPES.service })).toBeVisible();
  await expect(page.getByText("AUDTEST: Rs. 1,180 off")).toBeVisible();
});

// A payment carrying GST says GST is in it, with the split beneath; one carrying none says nothing of GST (above).
test("a payment that carried GST says it is included, and how it splits", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const path = `/api/payments/${client.servicePayment}`;
  const entry = await page.evaluate(async (url) => (await fetch(url)).json() as Promise<object>, path);
  const body = { ...entry, amount: 236_000, amount_ex_gst: 200_000 };
  assertInContract("client", "GET", path, 200, body);
  await page.route(`**${path}`, (route) => route.fulfill({ json: body }));
  await page.goto(`/payments/${client.servicePayment}`);
  await expect(page.getByRole("heading", { level: 1, name: appCopy.VISIT_TYPES.service })).toBeVisible();
  await expect(page.getByText(appCopy.includingGst, { exact: true })).toBeVisible();
  await expect(page.getByText(appCopy.gstSplit(rupees(200_000), rupees(36_000)), { exact: true })).toBeVisible();
});

test("each read surface meets WCAG 2.2 AA", async ({ page }) => {
  const client = fittedClient();
  const scan = async () => {
    expect(await axeViolations(page)).toEqual([]);
  };
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { name: appCopy.home.next.label })).toBeVisible();
  await scan();
  await tab(page, "Visits").click();
  await expect(page.getByText(/day · 12:00–12:30\spm · Imran$/)).toBeVisible();
  await scan();
  await page.goto(`/visits/${client.service.id}`);
  await expect(page.getByRole("button", { name: "Tax invoice PDF, opens in a new tab", exact: true })).toBeVisible();
  await scan();
  // The same screen with no invoice to open, which reads as a line rather than a link.
  await page.goto(`/visits/${client.consultation.id}`);
  await expect(page.getByText(appCopy.visits.detail.invoice.free)).toBeVisible();
  await scan();
  // The visit still to come, drawn as Home's card.
  await page.goto(`/visits/${client.next.id}`);
  await expect(page.getByRole("button", { name: appCopy.home.reschedule })).toBeVisible();
  await scan();
  // A visit's page sits under Visits, with a way back and no tabs.
  await page.goto("/photos");
  await page.getByRole("button", { name: `Front, after the visit, ${fullDate(client.service.date)}` }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await scan();
  await page.goto("/photos/compare");
  await expect(page.getByRole("slider")).toBeVisible();
  await scan();
  await page.goto("/payments");
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(3);
  await scan();
  // The first fit's payment, whose receipt Books has not issued yet.
  await page.getByRole("main").getByRole("link").nth(2).click();
  await page.getByRole("button", { name: appCopy.payments.receipt }).click();
  await expect(page.getByText(appCopy.payments.unavailable.notify)).toBeVisible();
  await scan();
});
