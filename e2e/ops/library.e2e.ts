// The call library in Settings (docs/decisions/0454-the-call-library.md): its list, a file read in the browser and added,
// one replaced over somebody else's, and an item checked, renamed, retired and brought back.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { LOCKED, pages, pdfOf } from "../../test/fixtures/pdf-file.ts";
import { axeViolations } from "../a11y.ts";
import { holds, named } from "../holds.ts";
import { fails } from "./answer.ts";
import { keptLibrary, LIBRARY, openLibrary } from "./fixtures/library.ts";
import { library as copy } from "../../apps/ops/src/content/library.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { settingsPageNames } from "../../apps/ops/src/content/settings-shell.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { drawerNamed } from "./form-drawer.ts";

const { TONE, PRICES, OWN, QUESTIONS, CARE, OLD_OFFER } = LIBRARY;
const button = (within: Page | Locator, name: string) => within.getByRole("button", { name, exact: true });

async function openItem(page: Page, name: string): Promise<Locator> {
  await button(page, copy.open(name)).click();
  return drawerNamed(page, name, true);
}

async function adding(page: Page): Promise<Locator> {
  await button(page, copy.add).click();
  return page.getByRole("dialog", { name: copy.add, exact: true });
}

/** What a box says is wrong with it; the form says it aloud as well, unseen. */
const wrong = (drawer: Locator, words: string | undefined) => drawer.locator("p").filter({ hasText: words ?? "?" });

const choose = (drawer: Locator, name: string, content: string | Uint8Array) =>
  drawer.getByLabel(copy.file, { exact: true }).setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(content),
  });

test("lists what is due a check first, then our own, the last checked next, and what is retired apart in the same columns", async ({
  page,
}) => {
  await openLibrary(page);
  const list = page.getByRole("region", { name: copy.title, exact: true });
  await expect(list.getByRole("row")).toHaveText([
    [copy.columns.name, copy.columns.role, ...OWN.used_by.map(({ name }) => name), copy.columns.checked].join(""),
    `Patch pricesPrices${copy.uses.used}${copy.uses.not}${copy.uses.not}${copy.uses.not}${copy.uses.not}14 Sep, Arjun Rao${copy.due}`,
    `Mane ManKnowledge${copy.uses.used}${copy.uses.used}${copy.uses.used}${copy.uses.used}${copy.uses.used}Today, by itself`,
    `Voice and toneBrand tone${copy.uses.used}${copy.uses.used}${copy.uses.used}${copy.uses.used}${copy.uses.used}19 Dec, Neha Kapoor`,
    `Demo questionsScript suggestions${copy.uses.used}${copy.uses.not}${copy.uses.not}${copy.uses.not}${copy.uses.not}17 Dec, Neha Kapoor`,
    `Care at homeKnowledge${copy.uses.none}12 Dec, Arjun Rao`,
  ]);
  await expect(button(page, copy.open(OLD_OFFER.name))).toBeHidden();
  await expect(page.getByRole("main").locator("summary")).toHaveAccessibleName(`${copy.retiredTitle} 1`);
  await page.getByRole("heading", { name: copy.retiredTitle, exact: true }).click();
  const lefts = await page
    .getByRole("columnheader", { name: copy.columns.role, exact: true })
    .evaluateAll((heads) => heads.map((head) => head.getBoundingClientRect().left));
  expect(lefts).toEqual([lefts[0], lefts[0]]);
  expect(await axeViolations(page)).toEqual([]);
});

test("reads a PDF in a worker of the browser's own, shows its text, and adds it", async ({ page }) => {
  const library = await openLibrary(page);
  const drawer = await adding(page);
  const started = page.waitForEvent("worker");
  await choose(drawer, "washing-and-drying.pdf", pdfOf(pages(["Wash twice a week."], ["Pat the hair dry."])));
  expect((await started).url()).toContain("/assets/pdf.worker");
  await expect(drawer.getByText("Wash twice a week.\n\nPat the hair dry.")).toBeVisible();
  await expect(drawer.getByLabel(copy.name)).toHaveValue("Washing and drying");
  expect(await axeViolations(page)).toEqual([]);

  const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/library"));
  await button(drawer, copy.add).click();
  expect((await sent).postDataJSON()).toEqual({
    name: "Washing and drying",
    role: "knowledge",
    file: "33333333-3333-4333-8333-000000000001",
    text: "Wash twice a week.\n\nPat the hair dry.",
  });
  await expect(page.getByText(copy.added)).toBeVisible();
  await expect(button(page, copy.open("Washing and drying"))).toBeVisible();
  expect(library.uploads).toEqual(["washing-and-drying.pdf"]);
});

const REFUSED = [
  ["a scan", "scan.pdf", pdfOf(pages([])), copy.refused.empty],
  ["a locked PDF", "locked.pdf", pdfOf(pages(["Hidden."]), LOCKED), copy.refused.locked],
  ["a damaged PDF", "broken.pdf", "%PDF-1.7\n1 0 ob", copy.refused.damaged],
  ["an old Word file", "old.doc", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), copy.refused.old],
  ["a picture", "photo.txt", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1]), copy.refused.other],
  ["22 pages of text", "long.txt", "word ".repeat(11_600), copy.refused.too_long(22, 15)],
] as const;
for (const [what, name, content, words] of REFUSED) {
  test(`refuses ${what} as it is chosen, and sends nothing`, async ({ page }) => {
    const library = await openLibrary(page);
    const drawer = await adding(page);
    await choose(drawer, name, content);
    await expect(wrong(drawer, words)).toBeVisible();
    await button(drawer, copy.add).click();
    await expect(wrong(drawer, words)).toBeVisible();
    await expect(drawer.getByLabel(copy.name)).toHaveCount(0);
    expect(library.uploads).toEqual([]);
  });
}

const { unsaved } = said;
for (const leave of [DISMISS.cancel, "Escape"]) {
  test(`asks before a file chosen to add is lost by ${leave}, and nothing where none is`, async ({ page }) => {
    await openLibrary(page);
    const drawer = await adding(page);
    const goes = () => (leave === "Escape" ? page.keyboard.press(leave) : button(drawer, leave).click());
    await goes();
    await expect(drawer).toBeHidden();

    await adding(page);
    await choose(drawer, "notes.txt", "Say the day and the time.");
    await expect(drawer.getByLabel(copy.name)).toHaveValue("Notes");
    await goes();
    await expect(page.getByText(unsaved.choices)).toBeVisible();
    await button(page, unsaved.no).click();
    await drawer.getByLabel(copy.name).fill("Days and times");
    await goes();
    await expect(page.getByText(unsaved.body([unsaved.of.name]))).toBeVisible();
    // It takes a press once it could be read, and this one does not wait for it as a click does.
    await expect(page.locator("dialog[data-unread]")).toHaveCount(0);
    // Both go at once: no question is left among the words of the drawer seen going.
    const goingWith = await button(page, unsaved.yes).evaluate((yes: HTMLElement) => {
      yes.click();
      return new Promise<[number, number]>((resolve) => {
        requestAnimationFrame(() => {
          const count = (what: string) => document.querySelectorAll(what).length;
          resolve([count("[data-leaving]"), count("[data-leaving] :is(dialog, [data-leaving])")]);
        });
      });
    });
    expect(goingWith).toEqual([1, 0]);
    await expect(drawer).toBeHidden();
    await expect(button(page, copy.add)).toBeFocused();
    await expect(page).toHaveURL(/\/settings\/library$/);
  });
}

test("asks on a phone as Back closes the drawer over a file chosen, and stays on the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  await page.goto("/settings");
  await page.goto("/settings/library");
  const drawer = await adding(page);
  await choose(drawer, "notes.txt", "Say the day and the time.");
  // Chosen once it is read: Back pressed before that has nothing to ask about.
  await expect(drawer.getByLabel(copy.name)).toHaveValue("Notes");
  await page.goBack();
  await button(page, unsaved.no).click();
  await expect(drawer.getByLabel(copy.name)).toHaveValue("Notes");
  await page.goBack();
  await button(page, unsaved.yes).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The next Back is the page's own: the drawer has left nothing in the history to step off.
  await expect(page).toHaveURL(/\/settings\/library$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
});

test("asks before a file chosen to replace one is lost, and goes back to the item", async ({ page }) => {
  await openLibrary(page, keptLibrary(), {}, `/settings/library?item=${TONE.id}`);
  const item = page.getByRole("dialog", { name: TONE.name, exact: true });
  const drawer = page.getByRole("dialog", { name: copy.replace.title, exact: true });
  await button(item, copy.replace.button).click();
  await choose(drawer, "tone-2.txt", "Say one thing, then listen.");
  await expect(drawer.getByText(copy.replace.now, { exact: true })).toBeVisible();
  await button(drawer, DISMISS.cancel).click();
  await expect(page.getByText(unsaved.choices)).toBeVisible();
  await button(page, unsaved.no).click();
  await button(drawer, DISMISS.cancel).click();
  await button(page, unsaved.yes).click();
  await expect(item).toBeVisible();

  await button(item, copy.replace.button).click();
  await choose(drawer, "tone-2.txt", "Say one thing, then listen.");
  await expect(drawer.getByText(copy.replace.now, { exact: true })).toBeVisible();
  await button(drawer, copy.replace.button).click();
  await expect(page.getByText(copy.replace.done(true))).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/library$/);
});

test("asks for a file, and a name, before it adds one", async ({ page }) => {
  await openLibrary(page);
  const drawer = await adding(page);
  await button(drawer, copy.add).click();
  await expect(wrong(drawer, copy.choose)).toBeVisible();
  await choose(drawer, "notes.txt", "Say the day and the time.");
  await drawer.getByLabel(copy.name).fill(" ");
  await button(drawer, copy.add).click();
  await expect(wrong(drawer, copy.addErrors.name)).toBeVisible();
});

test("says nothing is wrong with a file still being read, though Add is pressed", async ({ page }) => {
  await openLibrary(page);
  await page.evaluate(() => {
    File.prototype.arrayBuffer = () => new Promise<never>(() => undefined);
  });
  const drawer = await adding(page);
  await choose(drawer, "care.txt", "Wash it once a week.");
  await button(drawer, DISMISS.cancel).waitFor();
  await drawer.locator("form").evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
  });
  await expect(drawer.getByText("care.txt")).toBeVisible();
  await expect(drawer.getByLabel(copy.file, { exact: true })).not.toHaveAttribute("aria-invalid", "true");
  await expect(drawer.getByRole("alert")).toHaveCount(0);
});

test("says which item has the same words, and opens it", async ({ page }) => {
  await openLibrary(page);
  const drawer = await adding(page);
  await choose(drawer, "tone-again.txt", TONE.text ?? "");
  await button(drawer, copy.add).click();
  await expect(wrong(drawer, `${copy.refused.twice}${copy.refused.as}${TONE.name}.`)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await button(drawer, TONE.name).click();
  await expect(page.getByRole("dialog", { name: TONE.name, exact: true })).toBeVisible();
});

test("names a page with no text, and one cut short, before the file is added", async ({ page }) => {
  await openLibrary(page);
  const drawer = await adding(page);
  const cut = [...pages(["Wash twice a week."], [], ["Pat the hair dry."])];
  const words = "BT /F1 12 Tf 72 720 Td (Pat the hair dry.) Tj 0 -16 Td (Never ru";
  cut[8] = `<< /Length ${String(words.length)} >>\nstream\n${words}\nendstream`;
  await choose(drawer, "washing.pdf", pdfOf(cut));
  await expect(drawer.getByRole("status")).toHaveText(`${copy.leftOut.pages([2])} ${copy.leftOut.cut([3])}`);
  expect(await axeViolations(page)).toEqual([]);
  await button(drawer, copy.add).click();
  await expect(page.getByText(copy.added)).toBeVisible();
});

test("asks for a file before it replaces one, and says where it is the one in use", async ({ page }) => {
  await openLibrary(page);
  await button(await openItem(page, TONE.name), copy.replace.button).click();
  const drawer = page.getByRole("dialog", { name: copy.replace.title, exact: true });
  await button(drawer, copy.replace.button).click();
  await expect(drawer.getByRole("alert")).toHaveText(copy.choose);
  await choose(drawer, "tone.txt", TONE.text ?? "");
  await expect(drawer.getByRole("alert")).toHaveCount(0);
  await button(drawer, copy.replace.button).click();
  await expect(drawer.getByRole("alert")).toHaveText(copy.refused.in_use);
  await expect(button(drawer, TONE.name)).toHaveCount(0);
  await expect(button(drawer, copy.replace.button)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await choose(drawer, "care.txt", CARE.text ?? "");
  await button(drawer, copy.replace.button).click();
  await expect(button(drawer, CARE.name)).toBeVisible();
});

test("takes no other file while one is on its way", async ({ page }) => {
  let answer = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const library = keptLibrary();
  const kept = library.answers["POST /api/library"];
  await openLibrary(page, library, {
    "POST /api/library": async (route) => {
      await held;
      return kept?.(route);
    },
  });
  const drawer = await adding(page);
  const box = drawer.getByLabel(copy.file, { exact: true });
  await choose(drawer, "notes.txt", "Say the day and the time.");
  await button(drawer, copy.add).click();
  await expect(box).toBeDisabled();
  answer();
  await expect(page.getByText(copy.added)).toBeVisible();
});

test("asks before a file leaves Prices, and keeps the price lists it had", async ({ page }) => {
  const [now] = PRICES.versions;
  if (now === undefined) throw new Error("the made up price file has no version");
  const before = { ...now, version: 1, in_use: false, file: { name: "older-prices.pdf", kept: true } };
  await openLibrary(page, keptLibrary({ items: [OWN, { ...PRICES, versions: [{ ...now, version: 2 }, before] }] }));
  const drawer = await openItem(page, PRICES.name);
  const move = async (answer: string) => {
    await drawer.getByRole("button", { name: `Change ${copy.role}` }).click();
    await drawer.getByLabel(copy.role, { exact: true }).selectOption(copy.roles.knowledge);
    await button(drawer, "Save").click();
    await expect(page.getByText(copy.openUp.body)).toBeVisible();
    await button(page.getByRole("dialog", { name: copy.openUp.asks }), answer).click();
  };
  await move(copy.openUp.no);
  await expect(drawer.getByText(copy.roles.prices, { exact: true })).toHaveCount(2);
  await move(copy.openUp.yes);
  await expect(drawer.getByText(copy.roles.knowledge, { exact: true })).toHaveCount(2);
  await button(drawer, copy.history.useLabel("Arjun Rao, 14 Sep")).click();
  await expect(page.getByText(copy.history.opens(true))).toBeVisible();
});

test("keeps an older price list from whoever may not see prices, and offers no way back to it", async ({ page }) => {
  const [now, before] = TONE.versions;
  if (now === undefined || before === undefined) throw new Error("the made up file has no older one");
  const item = { ...TONE, versions: [now, { ...before, role: "prices" as const, file: null }] };
  await openLibrary(page, keptLibrary({ items: [OWN, item], seesPrices: false }));
  const drawer = await openItem(page, TONE.name);
  await expect(drawer.getByText(copy.hidden)).toBeVisible();
  await expect(button(drawer, copy.history.useLabel("Neha Kapoor, 9 Dec"))).toHaveCount(0);
});

test("opens the item an address asks for, one retired included, and forgets it once closed", async ({ page }) => {
  await openLibrary(page, keptLibrary(), {}, `/settings/library?item=${OLD_OFFER.id}`);
  const drawer = page.getByRole("dialog", { name: OLD_OFFER.name, exact: true });
  await expect(button(drawer, copy.restore.button)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/library$/);
});

test("keeps what was typed where a name is taken, and uploads the file once", async ({ page }) => {
  const library = await openLibrary(page);
  const drawer = await adding(page);
  await choose(drawer, "notes.txt", "Say the day and the time.");
  await drawer.getByLabel(copy.name).fill(OLD_OFFER.name);
  await button(drawer, copy.add).click();
  await expect(wrong(drawer, copy.addErrors.taken)).toBeVisible();
  await drawer.getByLabel(copy.name).fill("Days and times");
  await button(drawer, copy.add).click();
  await expect(button(page, copy.open("Days and times"))).toBeVisible();
  expect(library.uploads).toEqual(["notes.txt"]);
});

test("shows who replaced a file first, and puts this one in only once theirs is there to read", async ({ page }) => {
  const library = await openLibrary(page);
  await button(await openItem(page, TONE.name), copy.replace.button).click();
  const drawer = page.getByRole("dialog", { name: copy.replace.title, exact: true });
  await choose(drawer, "tone-2.txt", "Say one thing, then listen.");
  await expect(drawer.getByText(copy.replace.now, { exact: true })).toBeVisible();
  library.replacedByArjun(TONE.id, "Ask one question at a time.");
  await button(drawer, copy.replace.button).click();
  await expect(drawer.getByRole("alert")).toHaveText(
    `Arjun Rao replaced this file first, at 12:00 pm. ${copy.first.replaceAgain}`,
  );
  await expect(drawer.getByText(copy.replace.nowFrom("Arjun Rao"))).toBeVisible();
  await expect(drawer.getByText("Ask one question at a time.")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await button(drawer, copy.replace.button).click();
  await expect(page.getByText(copy.replace.done(true))).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect((await openItem(page, TONE.name)).getByText("Say one thing, then listen.")).toBeVisible();
});

test("puts a new price list in an item moved out of Prices only once that is said", async ({ page }) => {
  const library = await openLibrary(page);
  await button(await openItem(page, PRICES.name), copy.replace.button).click();
  const drawer = page.getByRole("dialog", { name: copy.replace.title, exact: true });
  await choose(drawer, "prices-2.txt", "Every size: say the technician tells them.");
  library.openedByArjun(PRICES.id);
  await button(drawer, copy.replace.button).click();
  await expect(drawer.getByRole("alert")).toHaveText(copy.first.opened);
  await expect(page.getByText(copy.replace.done(true))).toBeHidden();
  expect(await axeViolations(page)).toEqual([]);
  await button(drawer, copy.replace.button).click();
  await expect(page.getByText(copy.replace.done(true))).toBeVisible();
});

test("says an item is still right only of the text it showed", async ({ page }) => {
  const library = await openLibrary(page);
  const drawer = await openItem(page, PRICES.name);
  await expect(drawer.getByText(copy.due)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  library.replacedByArjun(PRICES.id, "Every size: ask.");
  await button(drawer, copy.stillRight.button).click();
  await expect(drawer.getByRole("alert")).toContainText(copy.first.readIt);
  await expect(drawer.getByText("Every size: ask.")).toBeVisible();
  await button(drawer, copy.stillRight.button).click();
  await expect(page.getByText("Checked. Due again on 23 Mar 2028.")).toBeVisible();
});

test("renames an item where its name reads, gives it a role, and goes back to the file before", async ({ page }) => {
  await openLibrary(page);
  const drawer = await openItem(page, TONE.name);
  await drawer.getByRole("button", { name: `Change ${copy.name}` }).click();
  await drawer.getByLabel(copy.name, { exact: true }).fill("How we speak");
  await button(drawer, "Save").click();
  const renamed = await drawerNamed(page, "How we speak", true);
  await renamed.getByRole("button", { name: `Change ${copy.role}` }).click();
  await renamed.getByLabel(copy.role, { exact: true }).selectOption(copy.roles.script);
  await button(renamed, "Save").click();
  await expect(renamed.getByText(copy.roles.script)).toHaveCount(2);

  await button(renamed, copy.history.useLabel("Neha Kapoor, 9 Dec")).click();
  await button(page, copy.history.yes).click();
  await expect(renamed.getByText("Speak slowly, and say the name once.")).toBeVisible();
  await expect(renamed.getByText("Neha Kapoor, today")).toBeVisible();
});

test("retires an item once asked, and brings it back from those retired", async ({ page }) => {
  await openLibrary(page);
  await button(await openItem(page, CARE.name), copy.retire.button).click();
  await expect(page.getByText(copy.retire.asks(CARE.name))).toBeVisible();
  const asked = page.getByRole("dialog", { name: copy.retire.asks(CARE.name) });
  await button(asked, copy.retire.button).click();
  await expect(page.getByText(copy.retire.done)).toBeVisible();
  await expect(button(page, copy.open(CARE.name))).toBeHidden();
  await page.getByRole("heading", { name: copy.retiredTitle, exact: true }).click();
  const drawer = await openItem(page, CARE.name);
  await expect(drawer.getByText(copy.retiredOn("2027-12-24T06:30:00.000Z", "2027-12-24", "Neha Kapoor"))).toBeVisible();
  await expect(drawer.getByRole("button", { name: `Change ${copy.name}` })).toHaveCount(0);
  await button(drawer, copy.restore.button).click();
  await expect(page.getByText(copy.restore.done)).toBeVisible();
  await expect(button(page, copy.open(CARE.name))).toBeVisible();
});

test("keeps the keyboard in a drawer that is changed, and in the page once one has closed", async ({ page }) => {
  await openLibrary(page);
  const opener = (name: string) => button(page, copy.open(name));
  const heading = page.getByRole("heading", { level: 1 });
  const replacing = page.getByRole("dialog", { name: copy.replace.title, exact: true });

  const drawer = await openItem(page, TONE.name);
  const held = drawer.locator(":focus").or(page.locator("dialog:focus"));
  await button(drawer, copy.history.useLabel("Neha Kapoor, 9 Dec")).click();
  await button(page, copy.history.yes).click();
  await expect(drawer.getByText("Neha Kapoor, today")).toBeVisible();
  await expect(held).toHaveCount(1);
  await button(drawer, copy.replace.button).click();
  await button(replacing, DISMISS.cancel).click();
  await expect(held).toHaveCount(1);
  await button(drawer, copy.replace.button).click();
  await choose(replacing, "tone-2.txt", "Say one thing, then listen.");
  await button(replacing, copy.replace.button).click();
  await expect(replacing).toBeHidden();
  await expect(opener(TONE.name)).toBeFocused();

  await button(await openItem(page, CARE.name), copy.retire.button).click();
  await button(page.getByRole("dialog", { name: copy.retire.asks(CARE.name) }), copy.retire.button).click();
  await expect(page.getByText(copy.retire.done)).toBeVisible();
  await expect(heading).toBeFocused();
  await page.getByRole("heading", { name: copy.retiredTitle, exact: true }).click();
  await button(await openItem(page, CARE.name), copy.restore.button).click();
  await expect(page.getByText(copy.restore.done)).toBeVisible();
  await expect(heading).toBeFocused();
});

test("names the kinds of call that use an item, each a link, and retires it from under none", async ({ page }) => {
  const lines = { ...QUESTIONS, used_by: TONE.used_by.slice(0, 3) };
  const library = await openLibrary(page, keptLibrary({ items: [lines, CARE] }));
  const drawer = await openItem(page, lines.name);
  await button(drawer, copy.retire.button).click();
  await expect(
    drawer.getByText(`Demo booking, Visit reminder and Check after a fit${copy.retire.used(3)}`),
  ).toBeVisible();
  await expect(drawer.getByRole("link").first()).toHaveAttribute("href", "/settings/kinds-of-call/demo_booking");
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");

  // Picked by a kind once it was open here: the API refuses it, and the kind is named all the same.
  const care = await openItem(page, CARE.name);
  await expect(care.getByText(copy.usedBy.none)).toBeVisible();
  library.pickedByAKind(CARE.id);
  await button(care, copy.retire.button).click();
  await button(page.getByRole("dialog", { name: copy.retire.asks(CARE.name) }), copy.retire.button).click();
  await expect(care.getByText(`Demo booking${copy.retire.used(1)}`)).toBeVisible();
});

test("retires the brand tone, though every kind uses it", async ({ page }) => {
  await openLibrary(page);
  const drawer = await openItem(page, TONE.name);
  await expect(drawer.getByRole("link")).toHaveCount(TONE.used_by.length);
  await button(drawer, copy.retire.button).click();
  await button(page.getByRole("dialog", { name: copy.retire.asks(TONE.name) }), copy.retire.button).click();
  await expect(page.getByText(copy.retire.done)).toBeVisible();
});

test("tells whoever retires an item that somebody did first, as done", async ({ page }) => {
  const library = await openLibrary(page);
  await button(await openItem(page, CARE.name), copy.retire.button).click();
  library.retiredByArjun(CARE.id);
  await button(page.getByRole("dialog", { name: copy.retire.asks(CARE.name) }), copy.retire.button).click();
  await expect(page.getByText(copy.retire.done)).toBeVisible();
});

test("shows a price file's name and role alone to whoever may not see prices", async ({ page }) => {
  const kept = { ...PRICES, hidden: true, mine: false, text: null, versions: [] };
  await openLibrary(page, keptLibrary({ items: [OWN, kept], seesPrices: false }));
  const drawer = await openItem(page, PRICES.name);
  await expect(drawer.getByText(copy.hidden)).toBeVisible();
  await expect(drawer.getByText(copy.history.title)).toHaveCount(0);
  await expect(drawer.getByRole("button")).toHaveCount(1);
  await drawer.getByRole("button").click();
  const add = await adding(page);
  await choose(add, "notes.txt", "Say the day and the time.");
  await expect(add.getByLabel(copy.role).getByRole("option")).toHaveText([
    copy.roles.knowledge,
    copy.roles.script,
    copy.roles.tone,
  ]);
});

test("reads our own item with where it is changed, and changes none of it", async ({ page }) => {
  await openLibrary(page, keptLibrary({ mayAdd: false }));
  await expect(button(page, copy.add)).toHaveCount(0);
  const drawer = await openItem(page, OWN.name);
  await expect(drawer.getByText("Made today, 6:10 am, from the site")).toBeVisible();
  const { words, areas, moves, services, referrals } = settingsPageNames;
  await expect(drawer.getByRole("link")).toHaveText([words, areas, moves, services, referrals]);
  await expect(drawer.getByRole("button")).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
});

test("shows a long text from its start, and all of it once asked", async ({ page }) => {
  await openLibrary(page);
  const drawer = await openItem(page, QUESTIONS.name);
  await expect(drawer.getByText("Question 40")).toHaveCount(0);
  await button(drawer, copy.showAll(2)).click();
  await expect(drawer.getByText("Question 40")).toBeVisible();
});

test("downloads a file as it was uploaded, and says where it is missing", async ({ page }) => {
  await openLibrary(page, keptLibrary(), {
    "GET /api/library/{item}/versions/{version}/file": (route) =>
      route.request().url().includes(TONE.id)
        ? route.fulfill({ body: "as it was", contentType: "application/octet-stream" })
        : fails(404, "not_found")(route),
  });
  const fetching = button(await openItem(page, TONE.name), copy.downloadLabel("voice-and-tone.docx"));
  const [download] = await Promise.all([page.waitForEvent("download"), fetching.click()]);
  expect(download.suggestedFilename()).toBe("voice-and-tone.docx");
  // The drawer stays open until the download is done with.
  await expect(fetching).not.toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("Escape");
  const drawer = await openItem(page, QUESTIONS.name);
  await button(drawer, copy.downloadLabel("demo-questions.txt")).click();
  await expect(drawer.getByRole("alert")).toHaveText(copy.fileMissing(true));
});

test("gives a long name two lines at a desk, what is retired in the same columns", async ({ page }) => {
  const LONG = "What people ask us before a first demo, and what we say back";
  await openLibrary(page, keptLibrary({ items: [OWN, { ...TONE, name: LONG }, OLD_OFFER] }));
  const name = button(page, copy.open(LONG));
  await expect(name).toBeVisible();
  const lines = await name.evaluate((shown) =>
    Math.round(shown.getBoundingClientRect().height / parseFloat(getComputedStyle(shown).lineHeight)),
  );
  expect(lines).toBe(2);
  await page.getByRole("heading", { name: copy.retiredTitle, exact: true }).click();
  const lefts = await page
    .getByRole("columnheader", { name: copy.columns.role, exact: true })
    .evaluateAll((heads) => heads.map((head) => head.getBoundingClientRect().left));
  expect(lefts).toEqual([lefts[0], lefts[0]]);
});

test("is rows on a phone, each opening its item", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  for (const line of [
    "Prices · Demo booking · checked 14 Sep",
    "Knowledge · Every kind",
    "Brand tone · Every kind · checked 19 Dec",
    "Knowledge · Not used · checked 12 Dec",
  ]) {
    await expect(page.getByText(line, { exact: true })).toBeVisible();
  }
  // A row as narrow as this one breaks between words, never inside a date.
  expect(await page.getByText("Prices · Demo booking · checked 14 Sep").textContent()).toContain("14\u00a0Sep");
  await page.getByRole("heading", { name: copy.retiredTitle, exact: true }).click();
  await expect(page.getByText("Knowledge · 2 Dec, Arjun Rao", { exact: true })).toBeVisible();
  await expect((await openItem(page, PRICES.name)).getByText("Checked 14 Sep by Arjun Rao")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

/** An item with the longest words it may have: a name of 60 letters and a file's of one unbroken word. */
const LONGEST = {
  ...TONE,
  role: "script" as const,
  used_by: TONE.used_by.slice(0, 3),
  name: "What people ask us before a first demo, and what we say back",
  versions: TONE.versions.map((version) => ({
    ...version,
    file: version.file && { ...version.file, name: `${"what-people-ask-us-".repeat(5)}.docx` },
  })),
};

for (const size of [
  { width: 320, zoom: 1 },
  { width: 390, zoom: 1.3 },
  { width: 1024, zoom: 1 },
  { width: 1280, zoom: 1 },
]) {
  test(`holds the library, an item and a file in its place at ${named(size)}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: 760 });
    const screen = "main, dialog";
    await openLibrary(page, keptLibrary({ items: [LONGEST, PRICES, OWN, OLD_OFFER] }));
    await page.getByRole("heading", { name: copy.retiredTitle, exact: true }).click();
    await holds(page, size, "the list", screen);
    const drawer = await openItem(page, LONGEST.name);
    await expect(drawer.getByText(copy.history.title, { exact: true })).toBeVisible();
    await holds(page, size, "an item", screen);
    await button(drawer, copy.retire.button).click();
    await expect(drawer.getByText(copy.retire.used(LONGEST.used_by.length))).toBeInViewport({ ratio: 1 });
    await holds(page, size, "an item in use", screen);
    await button(drawer, copy.replace.button).click();
    const replacing = page.getByRole("dialog", { name: copy.replace.title, exact: true });
    await choose(replacing, `${"what-we-say-now-".repeat(5)}.txt`, "Say one thing, then listen.");
    await expect(replacing.getByText(copy.replace.new, { exact: true })).toBeVisible();
    await holds(page, size, "a file in its place", screen);
  });
}
