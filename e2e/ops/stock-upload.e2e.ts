// Upload movements, from Stock's head (docs/decisions/0349-stock-movements-from-a-file.md): the template of each place
// in use and each item with what it holds, a file whose refused rows are each said by their line, and one recorded in
// order, said once done, or where a row refused as it was written stopped it.

import type { Page, Route } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, IMRAN, json, STOCK, type Answers } from "./fixtures.ts";
import { NOTHING_TO_SEND } from "./stock-fixtures.ts";
import { FILE_UNREAD } from "../../apps/ops/src/content/common.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { files } from "../../packages/ui/words.ts";
import { noThenYes, yesNow } from "./question.ts";

const words = stock.upload;
/** The template's own headings, and the columns the files below fill, read by those words in any order. */
const TEMPLATE_HEAD = Object.values(words.heads).join(",");
const HEAD = "Movement,Place ID,Place,Item code,Item,On hand,Quantity,To place,Lot,Expires,Note";

async function uploading(page: Page, extra: Answers = {}) {
  await answer(page, {
    "GET /api/stock": json(STOCK),
    "GET /api/stock/to-send": json(NOTHING_TO_SEND),
    ...extra,
  });
  await page.goto("/stock/on-hand");
  await page.getByRole("button", { name: words.title }).click();
  return page.getByRole("dialog", { name: words.title });
}

/** The file chosen, its rows after the template's head. */
const choose = (drawer: ReturnType<Page["getByRole"]>, ...rows: string[]) =>
  drawer.getByLabel(words.file).setInputFiles({
    name: "stock-movements.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([HEAD, ...rows].join("\n")),
  });

test("downloads a template of each place in use and each item, with what each holds", async ({ page }) => {
  const drawer = await uploading(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    drawer.getByRole("button", { name: words.template }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(words.templateName);
  const lines = (await readFile(await download.path(), "utf8")).trimEnd().split("\n");
  expect(lines[0]).toBe(TEMPLATE_HEAD);
  expect(lines).toContain(",central,National warehouse,tape_strips,Tape strips,Strip,120 strips,,,,,,");
  expect(lines).toContain(`,${IMRAN},Imran Qureshi,solvent,Solvent,"Bottle, 100 ml",1 bottle + 50 ml,,,,,,`);
  // Sameer's kit is no longer in use, so it is left out.
  expect(lines.filter((line) => line.includes("Sameer"))).toEqual([]);
});

test("says each row that cannot be recorded by its line, and records none", async ({ page }) => {
  const drawer = await uploading(page);
  await choose(
    drawer,
    `write_off,${IMRAN},,tape_strips,,,9,,,,Torn`,
    "count,central,,glue,,,4,,,,",
    `count,${IMRAN},,tape_strips,,,3,,,,`,
  );
  await expect(drawer.getByText(words.refused(2), { exact: true })).toBeVisible();
  await expect(drawer.getByText(words.row(2, words.whys.held), { exact: true })).toBeVisible();
  await expect(drawer.getByText(words.row(3, words.whys.item), { exact: true })).toBeVisible();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push(request.url());
  });
  await drawer.getByRole("button", { name: words.submit(0) }).click();
  await expect(drawer.getByLabel(words.file)).toBeFocused();
  expect(sent).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
});

test("records the file's movements in its order, and says how many", async ({ page }) => {
  const drawer = await uploading(page);
  // After the page's own answers, which a later route would otherwise stand in front of.
  const sent: unknown[] = [];
  await page.route("**/api/stock/movements", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { ...STOCK, recorded: 2, refused: null } });
  });
  await choose(
    drawer,
    `transfer,central,,tape_strips,,,20,Imran Qureshi,,,`,
    ",central,,solvent,,,,,,,",
    `count,${IMRAN},,tape_strips,,,23,,,,`,
  );
  await expect(drawer.getByText(words.read(2), { exact: true })).toBeVisible();
  await noThenYes(page, drawer.getByRole("button", { name: words.submit(2) }), `${words.submit(2)}?`);

  await expect(page.getByRole("status").getByText(words.done(2))).toBeVisible();
  await expect(drawer).toBeHidden();
  expect(sent).toEqual([
    {
      movements: [
        { kind: "transfer", consumable_code: "tape_strips", quantity: 20, from: "central", to: IMRAN },
        {
          kind: "count",
          consumable_code: "tape_strips",
          place_id: IMRAN,
          counted: 23,
          lot_code: null,
          expires_on: null,
        },
      ],
    },
  ]);
});

test("locks the file box while the rows are being recorded, and opens it again once they stop", async ({ page }) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  const drawer = await uploading(page, {
    "POST /api/stock/movements": async (route: Route) => {
      await held;
      return json({ ...STOCK, recorded: 1, refused: { index: 1, fields: ["quantity.held"] } }, 201)(route);
    },
  });
  await choose(drawer, `count,${IMRAN},,tape_strips,,,5,,,,`, `write_off,${IMRAN},,tape_strips,,,2,,,,Lost`);
  const file = drawer.getByLabel(words.file);
  await expect(file).toBeEnabled();
  await drawer.getByRole("button", { name: words.submit(2) }).click();
  await yesNow(page).click();
  await expect(drawer.getByRole("button", { name: words.recording })).toBeVisible();
  await expect(file).toBeDisabled();

  letGo(undefined);
  await expect(drawer.getByRole("alert")).toHaveText(words.stopped(1, 3, words.whys.held));
  await expect(file).toBeEnabled();
});

test("says the line a row refused as it was written stopped at, keeping what landed", async ({ page }) => {
  const drawer = await uploading(page, {
    "POST /api/stock/movements": json({ ...STOCK, recorded: 1, refused: { index: 1, fields: ["quantity.held"] } }, 201),
  });
  await choose(drawer, `count,${IMRAN},,tape_strips,,,5,,,,`, `write_off,${IMRAN},,tape_strips,,,2,,,,Lost`);
  await drawer.getByRole("button", { name: words.submit(2) }).click();
  await yesNow(page).click();

  // The lines recorded are not to go again, and the box is emptied so the fixed file is read afresh.
  await expect(drawer.getByRole("alert")).toHaveText(words.stopped(1, 3, words.whys.held));
  await expect(drawer.getByRole("button", { name: words.submit(0) })).toBeVisible();
  expect(await drawer.getByLabel(words.file).inputValue()).toBe("");
});

test("says what landed where a request fails partway through a long file", async ({ page }) => {
  const drawer = await uploading(page);
  let requests = 0;
  await page.route("**/api/stock/movements", (route) => {
    requests += 1;
    return requests === 1
      ? route.fulfill({ status: 201, json: { ...STOCK, recorded: 25, refused: null } })
      : route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "e2e" } } });
  });
  // Thirty counts of Imran's tape strips, 25 a request.
  await choose(drawer, ...Array.from({ length: 30 }, (_, at) => `count,${IMRAN},,tape_strips,,,${String(at)},,,,`));
  await drawer.getByRole("button", { name: words.submit(30) }).click();
  await yesNow(page).click();

  // No answer for the second request: its rows may have landed, so it says so rather than a count, and keeps the file.
  await expect(drawer.getByRole("alert").filter({ hasText: words.unsure(26, 31) })).toBeVisible();
  expect(requests).toBe(2);
  await page.route("**/api/stock/movements", (route) =>
    route.fulfill({ status: 201, json: { ...STOCK, recorded: 5, refused: null } }),
  );
  await drawer.getByRole("button", { name: words.submit(5) }).click();
  await expect(drawer.getByRole("heading", { name: `${words.submit(5)}?` })).toBeVisible();
  await yesNow(page).click();
  await expect(page.getByRole("status").getByText(words.done(30))).toBeVisible();
});

test("says exactly what landed where a later request is refused whole", async ({ page }) => {
  const drawer = await uploading(page);
  let requests = 0;
  await page.route("**/api/stock/movements", (route) => {
    requests += 1;
    return requests === 1
      ? route.fulfill({ status: 201, json: { ...STOCK, recorded: 25, refused: null } })
      : route.fulfill({ status: 404, json: { error: { code: "not_found", request_id: "e2e" } } });
  });
  await choose(drawer, ...Array.from({ length: 30 }, (_, at) => `count,${IMRAN},,tape_strips,,,${String(at)},,,,`));
  await drawer.getByRole("button", { name: words.submit(30) }).click();
  await yesNow(page).click();

  // A refused request wrote nothing, so the rows before it are the ones that landed.
  await expect(drawer.getByRole("alert").filter({ hasText: words.partly(26) })).toBeVisible();
  await expect(drawer.getByText(stock.errors.not_found)).toBeVisible();
});

test("says why a file that is not the template cannot be recorded, and keeps the file it holds until it is removed", async ({
  page,
}) => {
  const drawer = await uploading(page);
  await drawer.getByLabel(words.file).setInputFiles({
    name: "other.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("pincode,served\n122018,yes"),
  });
  await expect(drawer.getByText(words.header, { exact: true })).toBeVisible();

  await choose(drawer, `count,${IMRAN},,tape_strips,,,5,,,,`);
  await expect(drawer.getByText(words.read(1), { exact: true })).toBeVisible();
  // Opened again and closed with nothing chosen: the box shows the file it had, and its rows still wait.
  const picker = page.waitForEvent("filechooser");
  await drawer.getByLabel(words.file).click();
  await picker;
  await expect(drawer.getByText(words.templateName)).toBeVisible();
  await expect(drawer.getByText(words.read(1), { exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: files.remove }).click();
  await expect(drawer.getByText(files.choose, { exact: true })).toBeVisible();
  await expect(drawer.getByText(words.read(1), { exact: true })).toBeHidden();
  await expect(drawer.getByText(words.missing, { exact: true })).toHaveCount(0);
  // Pressed with no file, it records nothing, and the box says what it needs.
  await drawer.getByRole("button", { name: words.submit(0) }).click();
  await expect(drawer.getByText(words.missing, { exact: true })).toBeVisible();
  const file = drawer.getByLabel(words.file);
  await expect(file).toBeFocused();
  // The box is the red its words are.
  const line = drawer.getByText(words.missing, { exact: true });
  const red = await line.evaluate((said) => getComputedStyle(said).color);
  await expect(file.locator("..")).toHaveCSS("border-top-color", red);
});

test("leaves nothing to record where the file that takes another's place cannot be read, and says so", async ({
  page,
}) => {
  const drawer = await uploading(page);
  await choose(drawer, `count,${IMRAN},,tape_strips,,,5,,,,`);
  await expect(drawer.getByRole("button", { name: words.submit(1) })).toBeEnabled();
  await page.evaluate(() => {
    File.prototype.text = () => Promise.reject(new DOMException("moved", "NotReadableError"));
  });
  await drawer.getByLabel(words.file).setInputFiles({
    name: "tuesday.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(HEAD),
  });
  await expect(drawer.getByRole("alert").filter({ hasText: FILE_UNREAD })).toBeVisible();
  await expect(drawer.getByText("tuesday.csv")).toBeVisible();
  // Pressed, it records nothing and still says why.
  await drawer.getByRole("button", { name: words.submit(0) }).click();
  await expect(drawer.getByLabel(words.file)).toBeFocused();
  await expect(drawer.getByRole("alert").filter({ hasText: FILE_UNREAD })).toBeVisible();
});

test("asks for no file while the one chosen is being read", async ({ page }) => {
  const drawer = await uploading(page);
  await drawer.getByRole("button", { name: words.submit(0) }).click();
  await expect(drawer.getByText(words.missing, { exact: true })).toBeVisible();
  await page.evaluate(() => {
    File.prototype.text = () => new Promise<never>(() => undefined);
  });
  await choose(drawer);
  await expect(drawer.getByText(words.templateName)).toBeVisible();
  await expect(drawer.getByText(words.missing, { exact: true })).toHaveCount(0);
  await expect(drawer.getByLabel(words.file)).not.toHaveAttribute("aria-invalid");
});

test("keeps Record a movement to the places one's role records at, as the file is", async ({ page }) => {
  await answer(page, {
    "GET /api/stock": json({ ...STOCK, recordable_places: [IMRAN] }),
    "GET /api/stock/to-send": json(NOTHING_TO_SEND),
  });
  await page.goto("/stock/on-hand");
  await page.getByRole("button", { name: stock.record.title }).click();
  const form = page.getByRole("dialog", { name: stock.record.title });
  // One place has nowhere to send to, so no transfer is offered.
  await expect(form.getByLabel(stock.record.kinds.transfer)).toHaveCount(0);
  await form.getByLabel(stock.record.kinds.count).check();
  await expect(form.getByLabel(stock.record.place).getByRole("option")).toHaveText(["Imran Qureshi"]);
});

test("offers a transfer between the places one's role records at, and those alone", async ({ page }) => {
  await answer(page, {
    "GET /api/stock": json({ ...STOCK, recordable_places: ["central", IMRAN] }),
    "GET /api/stock/to-send": json(NOTHING_TO_SEND),
  });
  await page.goto("/stock/on-hand");
  await page.getByRole("button", { name: stock.record.title }).click();
  const form = page.getByRole("dialog", { name: stock.record.title });
  await form.getByLabel(stock.record.kinds.transfer).check();
  for (const end of [stock.record.from, stock.record.to]) {
    await expect(form.getByLabel(end, { exact: true }).getByRole("option")).toHaveText([
      "National warehouse",
      "Imran Qureshi",
    ]);
  }
});

test("offers neither drawer to one who may record at no place in use", async ({ page }) => {
  await answer(page, {
    "GET /api/stock": json({ ...STOCK, recordable_places: [] }),
    "GET /api/stock/to-send": json(NOTHING_TO_SEND),
  });
  await page.goto("/stock/on-hand");
  await expect(page.getByRole("region", { name: stock.onHand })).toBeVisible();
  await expect(page.getByRole("button", { name: words.title })).toHaveCount(0);
  await expect(page.getByRole("button", { name: stock.record.title })).toHaveCount(0);
});
