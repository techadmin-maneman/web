// The buttons of the hair patch step (apps/tech/src/steps/PieceScan.tsx), under the scanner and with no label to read:
// what goes on with the step on one line, and what ends it alone beneath.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { JOB_ID, ROHITS_PIECE, ROHITS_PROFILE } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { queuedOnPhone } from "./on-phone.ts";
import { holding, startedThrough, stepAction } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import hindi from "../../apps/tech/src/lang/app-hi.json" with { type: "json" };
import catalog from "../../design/tech-redesign/strings-hi.json" with { type: "json" };

const { typeCode, noLabel, scanInstead, cannotFit } = techCopy.steps.piece;
const HINDI: Readonly<Record<string, string>> = { ...catalog.strings, ...hindi.strings };
const SIZES = [390, 360].flatMap((width) => [1, 1.3].map((text) => ({ width, text })));

const boxOf = (button: Locator) =>
  button.evaluate((each) => {
    const { left, right, top, bottom } = each.getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(document.createTreeWalker(each, NodeFilter.SHOW_TEXT).nextNode() ?? each);
    return { left, right, top, bottom, lines: words.getClientRects().length, cut: each.scrollWidth > each.clientWidth };
  });

/** They share a line, or at larger text stand one beneath another; 8 px between any two, each whole. */
async function standApart(page: Page, buttons: readonly Locator[]): Promise<void> {
  for (const { width, text } of SIZES) {
    const size = `${String(width)} px, text at ${String(text * 100)}%`;
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((by) => {
      document.documentElement.style.fontSize = `${String(by * 100)}%`;
    }, text);
    const boxes = await Promise.all(buttons.map(boxOf));
    if (text === 1) expect(new Set(boxes.map(({ top }) => Math.round(top))).size, `one line at ${size}`).toBe(1);
    for (const [index, box] of boxes.slice(1).entries()) {
      const before = boxes[index] ?? box;
      expect(Math.max(box.left - before.right, box.top - before.bottom), `apart at ${size}`).toBeGreaterThanOrEqual(
        7.5,
      );
    }
    for (const box of boxes) {
      expect(box.bottom - box.top, `a gloved tap high at ${size}`).toBeGreaterThanOrEqual(48);
      expect(box.right, `inside the phone at ${size}`).toBeLessThanOrEqual(width);
      expect(box.cut, `whole at ${size}`).toBe(false);
    }
  }
}

for (const language of ["en", "hi"] as const)
  test(`keeps the hair patch step's buttons apart and whole on a phone, in ${language}`, async ({ page }) => {
    const fake = await fakeTech(page);
    fake.type = "replacement";
    fake.pieces = [{ ...ROHITS_PIECE, fitted_at: "2020-07-02" }];
    fake.kitHairSystems = holding("standard", "MM-STD-5120-A");
    startedThrough(fake, "before_photos");
    await page.addInitScript((chosen) => {
      window.localStorage.setItem("mm-tech-language", chosen);
    }, language);
    await page.goto(`/jobs/${JOB_ID}/piece`);
    const said = (words: string) => {
      const name = language === "hi" ? (HINDI[words] ?? words) : words;
      return page.getByRole("button", { name, exact: true });
    };
    await expect(said(typeCode)).toBeVisible();
    const three = [said(typeCode), said(noLabel), said(cannotFit.action)];
    // As the drawing has them; in Hindi their words are longer than a third of a phone.
    const lines = (await Promise.all(three.map(boxOf))).map((box) => box.lines);
    if (language === "en") expect(lines, "no button's words run on to a second line").toEqual([1, 1, 1]);
    await standApart(page, three);
    for (const { width, height, text } of [
      { width: 360, height: 844, text: 130 },
      { width: 390, height: 664, text: 100 },
    ]) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await page.evaluate((by) => {
        document.documentElement.style.fontSize = `${String(by)}%`;
      }, text);
      await said(typeCode).click();
      const box = page.getByRole("textbox");
      await expect(box).toBeFocused();
      // Nothing, the foot least of all, lies over its lower edge, and the step goes on beneath it.
      const inSight = box.evaluate((each) => {
        const { left, bottom } = each.getBoundingClientRect();
        const beneath = document.elementFromPoint(left + 20, bottom + 12);
        return document.elementFromPoint(left + 20, bottom - 2) === each && beneath?.contains(each) === true;
      });
      expect(await inSight, `in sight at ${String(width)} by ${String(height)}`).toBe(true);
      const typed = await boxOf(box);
      expect(typed.top - (await boxOf(said(cannotFit.action))).bottom).toBeGreaterThanOrEqual(12);
    }
    await page.reload();
    await said(noLabel).click();
    await expect(said(scanInstead)).toBeVisible();
    await standApart(page, [said(scanInstead), said(cannotFit.action)]);
  });

/** The camera reads this once the page is told `label-shown`: a fake camera shows its decoder no label. */
async function cameraReads(page: Page, label: string): Promise<void> {
  await page.addInitScript((read) => {
    let isShown = false;
    window.addEventListener("label-shown", () => {
      isShown = true;
    });
    window.Worker = class extends EventTarget {
      postMessage({ id }: { id: number }) {
        const data = isShown ? read : null;
        isShown = false;
        setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: { id, type: "qrResult", data } })), 50);
      }
      terminate() {
        // Nothing to stop.
      }
    } as unknown as typeof Worker;
  }, label);
}

const { checkAgain, expired, malformed, notThisClient, offline, otherThanFitted, scanTitle, typedLabel, unknown } =
  techCopy.steps.piece;
const PHONES = [
  { width: 360, height: 844, text: 130 },
  { width: 390, height: 664, text: 100 },
];
const KITS_OWN = "MM-STD-5120-A";
const NOT_IN_KIT = "MM-STD-7193-C";
const ANOTHER_CLIENTS = "MM-STD-9999-Z";

/** The step on a phone of this size, its kit holding one hair system, whose label is KITS_OWN. */
async function stepOpen(
  page: Page,
  phone: (typeof PHONES)[number],
  kit: { readonly expires?: string; readonly isOther?: boolean; readonly isUnlabelled?: boolean } = {},
) {
  await page.setViewportSize(phone);
  const fake = await fakeTech(page);
  fake.type = "replacement";
  fake.pieces = [{ ...ROHITS_PIECE, fitted_at: "2020-07-02" }];
  if (kit.isOther === true) fake.profile = ROHITS_PROFILE;
  fake.kitHairSystems = holding("standard", KITS_OWN).map((each) => ({
    ...each,
    units: kit.isUnlabelled === true ? [] : each.units.map((unit) => ({ ...unit, expires_on: kit.expires ?? null })),
  }));
  startedThrough(fake, "before_photos");
  return fake;
}

/** The page as drawn, its text then at this phone's size: set before the page is drawn, it would not hold. */
async function textOf(page: Page, { text }: (typeof PHONES)[number]): Promise<void> {
  const size = await page.evaluate((by) => {
    document.documentElement.style.fontSize = `${String(by)}%`;
    return getComputedStyle(document.documentElement).fontSize;
  }, text);
  expect(size).toBe(`${String((16 * text) / 100)}px`);
}

/** Whatever on the page is scrolled, by how much. */
const scrolled = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("*")].filter((each) => each.scrollTop > 0).map((each) => each.scrollTop),
  );

/** Whole above the foot, with nothing scrolled by hand. */
async function inSight(said: Locator, when: string): Promise<void> {
  await expect(said, when).toBeVisible();
  await expect
    .poll(
      () =>
        said.evaluate((each) => {
          // Down its middle: a pill's round ends leave its corners to what is behind it.
          const { left, width, top, bottom } = each.getBoundingClientRect();
          const middle = left + width / 2;
          return [top + 4, bottom - 4].every((y) => each.contains(document.elementFromPoint(middle, y)));
        }),
      { message: `in sight ${when}` },
    )
    .toBe(true);
}

const ways = {
  read: async (page: Page) => {
    await page.evaluate(() => window.dispatchEvent(new Event("label-shown")));
  },
  typed: async (page: Page, label: string) => {
    await page.getByRole("button", { name: typeCode, exact: true }).click();
    await expect(page.getByRole("textbox", { name: typedLabel })).toBeFocused();
    await page.keyboard.type(label);
  },
};

// The last said of each stands lowest.
const ANSWERS = [
  { name: "is no label", label: "MM-STD-71", says: [malformed] },
  { name: "is not in the kit", label: NOT_IN_KIT, says: [unknown] },
  { name: "is another client's", label: ANOTHER_CLIENTS, says: [notThisClient] },
  {
    name: "is another client's, a hair system picked",
    label: ANOTHER_CLIENTS,
    kit: { isUnlabelled: true },
    says: [notThisClient],
  },
  { name: "has expired", label: KITS_OWN, kit: { expires: "2020-01-31" }, says: [expired] },
  { name: "is not checked for want of signal", label: NOT_IN_KIT, isOffline: true, says: [checkAgain, offline] },
  { name: "is the kit's own, not checked", label: KITS_OWN, isOffline: true, says: [checkAgain, offline] },
  {
    name: "is the kit's own for another fit, not checked",
    label: KITS_OWN,
    kit: { isOther: true },
    isOffline: true,
    says: [checkAgain, otherThanFitted, offline],
  },
  {
    name: "has expired, not checked",
    label: KITS_OWN,
    kit: { expires: "2020-01-31" },
    isOffline: true,
    says: [checkAgain, expired, offline],
  },
] as const;

for (const phone of PHONES)
  for (const [way, given] of Object.entries(ways))
    for (const answer of ANSWERS) {
      const size = `${String(phone.width)} by ${String(phone.height)}`;
      test(`says above the foot that a code ${way} ${answer.name}, at ${size}`, async ({ page }) => {
        const { label, says } = answer;
        const fake = await stepOpen(page, phone, "kit" in answer ? answer.kit : {});
        await cameraReads(page, label);
        await page.goto(`/jobs/${JOB_ID}/piece`);
        await expect(page.getByRole("button", { name: typeCode, exact: true })).toBeVisible();
        await textOf(page, phone);
        if (label === ANOTHER_CLIENTS && "kit" in answer) await page.getByRole("button", { name: /Kit stock/ }).click();
        fake.online = !("isOffline" in answer);
        await given(page, label);
        for (const words of says)
          await inSight(
            words === checkAgain
              ? page.getByRole("button", { name: words, exact: true })
              : page.getByText(words, { exact: true }),
            words,
          );
      });
    }

for (const phone of PHONES)
  for (const [way, given] of Object.entries(ways))
    for (const { name, label, says, ...rest } of ANSWERS.filter((each) => !("isOffline" in each)))
      test(`a press goes to why a code ${way} ${name}, at ${String(phone.width)}`, async ({ page }) => {
        await stepOpen(page, phone, "kit" in rest ? rest.kit : {});
        await cameraReads(page, label);
        await page.goto(`/jobs/${JOB_ID}/piece`);
        const type = page.getByRole("button", { name: typeCode, exact: true });
        await expect(type).toBeVisible();
        await textOf(page, phone);
        await given(page, label);
        const [reason] = says;
        await inSight(page.getByText(reason, { exact: true }), reason);
        await page.evaluate(() => {
          for (const each of document.querySelectorAll("*")) each.scrollTop = 0;
        });
        await stepAction(page).click();
        const box = page.getByRole("textbox", { name: typedLabel });
        const marked = way === "typed" || reason === malformed ? box : type;
        await expect(marked).toBeFocused();
        await expect(marked).toHaveAccessibleDescription(reason);
        await inSight(marked, "the mark");
        await inSight(page.getByText(reason, { exact: true }), reason);
      });

/** The step on the shorter phone, its kit a list of hair systems for another fit whose pieces carry no labels. */
async function kitOfOthers(page: Page): Promise<void> {
  const phone = { width: 390, height: 664, text: 100 };
  const fake = await stepOpen(page, phone, { isOther: true, isUnlabelled: true });
  fake.kitHairSystems = Array.from({ length: 8 }, (_, at) =>
    fake.kitHairSystems.map((each) => ({ ...each, code: `hs_${String(at)}`, name: `Kit stock ${String(at)}` })),
  ).flat();
  await page.goto(`/jobs/${JOB_ID}/piece`);
  await expect(page.getByRole("button", { name: typeCode, exact: true })).toBeVisible();
  await textOf(page, phone);
}

test("goes back to the scanner's heading, not to a warning beneath, where no code was read or typed", async ({
  page,
}) => {
  await kitOfOthers(page);
  await page.getByRole("button", { name: noLabel, exact: true }).click();
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: scanInstead, exact: true }).click();
  await expect(page.getByText(otherThanFitted, { exact: true })).toBeAttached();
  await inSight(page.getByRole("heading", { name: scanTitle, exact: true }), "the heading");
});

test("stays by the kit's list as a hair system is picked after another client's label", async ({ page }) => {
  await kitOfOthers(page);
  await ways.typed(page, ANOTHER_CLIENTS);
  await inSight(page.getByText(notThisClient, { exact: true }), notThisClient);
  const last = page.getByRole("button", { name: /Kit stock 7/ });
  await last.click();
  await expect(page.getByText(otherThanFitted, { exact: true })).toBeAttached();
  await inSight(last, "the one picked");
});

test("keeps the keyboard where it is as a code is read, and Check again apart from the buttons above it", async ({
  page,
}) => {
  const [phone] = PHONES;
  if (phone === undefined) return;
  const fake = await stepOpen(page, phone);
  await cameraReads(page, "MM-STD-71");
  await page.goto(`/jobs/${JOB_ID}/piece`);
  await expect(page.getByRole("button", { name: typeCode, exact: true })).toBeVisible();
  await textOf(page, phone);
  await ways.read(page);
  const box = page.getByRole("textbox", { name: typedLabel });
  await expect(page.getByText(malformed, { exact: true })).toBeVisible();
  // Asked for, the keyboard goes to the box, which stays once emptied.
  await expect(box).not.toBeFocused();
  await page.getByRole("button", { name: typeCode, exact: true }).click();
  await expect(box).toBeFocused();
  await box.fill("");
  await expect(box).toBeFocused();
  fake.online = false;
  await box.fill(NOT_IN_KIT);
  const again = page.getByRole("button", { name: checkAgain, exact: true });
  await expect(again).toBeVisible();
  const above = await boxOf(page.getByRole("button", { name: cannotFit.action, exact: true }));
  expect((await boxOf(again)).top - above.bottom).toBeGreaterThanOrEqual(11.5);
});

for (const phone of PHONES)
  test(`scrolls nothing for a code sent before until Check again is pressed, on a phone ${String(phone.width)} by ${String(phone.height)}`, async ({
    page,
  }) => {
    await stepOpen(page, phone);
    await page.goto("/");
    // The phone's store is open once Today is drawn.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await queuedOnPhone(page, [
      {
        id: "01000000-0000-7000-8000-00000000000d",
        kind: "piece",
        route: "piece",
        body: { piece_code: NOT_IN_KIT },
        refused: { note: "invalid_request", fields: ["piece_code"] },
      },
    ]);
    const lookup = "**/api/tech/pieces/lookup*";
    await page.route(lookup, (route) => route.abort());
    await page.goto("/waiting");
    await expect(page.getByRole("button", { name: techCopy.queue.correct })).toBeVisible();
    await textOf(page, phone);
    await page.getByRole("button", { name: techCopy.queue.correct }).click();
    const again = page.getByRole("button", { name: checkAgain, exact: true });
    await expect(again).toBeVisible();
    await expect(page.getByText(offline, { exact: true })).toBeVisible();
    expect(await scrolled(page)).toEqual([]);
    await page.unroute(lookup);
    await again.click();
    await inSight(page.getByText(unknown, { exact: true }), "once checked again");
  });
