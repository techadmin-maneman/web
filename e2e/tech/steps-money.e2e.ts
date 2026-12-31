// Where money or a send stands, whole on one line on every phone, in both languages and at 130% text: "Sent · not" over
// "paid" reads as paid. It shares its line only with 16 px to spare; else it has the line alone, inside its card.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { closeOut, fitApproval, ownPatch, steps } from "../../apps/tech/src/content.ts";
import { toHindi } from "../../apps/tech/src/lang/hindi.ts";
import { addedOf, DYE, fakeAddOns, SCALP, type Added } from "./fake-add-ons.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { JOB_ID, type Step } from "./fixtures.ts";
import { ago, holding, startedThrough } from "./steps-fixtures.ts";

const { payment, advance } = closeOut;

/** What is wrong with the words on the screen: missing, on two lines, past their card's room, over or near a button. */
const wrongWith = (page: Page, words: string, spare: number): Promise<string[]> =>
  page.evaluate(
    ([said, least]) => {
      const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
      const wrong: string[] = [];
      let found = 0;
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const from = node.textContent?.indexOf(said) ?? -1;
        const holder = node.parentElement;
        if (from < 0 || holder === null || !holder.checkVisibility() || holder.closest('[class*="hidden" i]') !== null)
          continue;
        found += 1;
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, from + said.length);
        const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
        if (lines !== 1) wrong.push(`on ${String(lines)} lines`);
        let card: HTMLElement = holder;
        while (card.parentElement !== null && getComputedStyle(card).borderTopLeftRadius === "0px")
          card = card.parentElement;
        const box = range.getBoundingClientRect();
        const past = box.right - Math.min(card.getBoundingClientRect().right, window.innerWidth);
        if (past > 0) wrong.push(`${String(Math.round(past))} px past its card`);
        let column: HTMLElement = holder;
        while (column.parentElement !== null && getComputedStyle(column).display === "inline")
          column = column.parentElement;
        const out = box.right - column.getBoundingClientRect().right;
        if (out > 1) wrong.push(`${String(Math.round(out))} px past its column`);
        for (const button of card.querySelectorAll("button")) {
          if (button.contains(node)) continue;
          const its = button.getBoundingClientRect();
          const isOver =
            its.left < box.right && its.right > box.left && its.top < box.bottom - 1 && its.bottom > box.top + 1;
          if (isOver) wrong.push(`under "${button.getAttribute("aria-label") ?? button.textContent}"`);
        }
        let line: HTMLElement = holder;
        while (line.parentElement !== null && line.parentElement !== card) line = line.parentElement;
        const beside = [...line.querySelectorAll('button, [aria-hidden="true"]')]
          .filter((each) => !each.contains(node))
          .map((each) => each.getBoundingClientRect())
          .filter((its) => its.width > 1 && its.top < box.bottom - 1 && its.bottom > box.top + 1);
        const after = beside.map(({ left }) => left).filter((left) => left > box.left);
        const room = Math.min(line.getBoundingClientRect().right, ...after) - box.right;
        if (beside.length > 0 && room < least)
          wrong.push(`shares its line with ${String(Math.round(room))} px to spare`);
      }
      return found === 0 ? ["not on the screen"] : wrong;
    },
    [words, spare] as const,
  );

const TO_CLOSE: readonly Step[] = ["before_photos", "checklist", "consumables", "after_photos"];
const LINK = { url: "https://rzp.io/i/made", paid: false, closed: false };
const ADVANCE = {
  ...{ hair_system: "Mane Man Natural", price: 4_500_000, share_percent: 20, amount: 900_000, hours: 24, url: null },
};
/** A demo changed into the service of the client's own patch, which they agreed to. */
const changed = (price: number, link: Fake["paymentLink"]): Partial<Fake> => ({
  service: { tier: "own_patch", name: "Service, your own hair patch" },
  ownPatch: { accepted_at: ago(2), asked_at: ago(4), asks: 1, price },
  badge: "at_visit",
  paymentLink: link,
});
const added = (over: Partial<Added>): Added => ({ ...addedOf(SCALP), price: 150_000, agreed: true, ...over });
const approved = (state: "paid" | "free"): Partial<Fake> => ({
  ...{ type: "first_fit", oneVisit: true, payBeforeFit: true },
  kitHairSystems: holding("natural", "MM-NAT-5120-A"),
  fitApproval: {
    ...{ state, product: "natural", asks: 1, refunded: false },
    ...{ asked_at: ago(9), answered_at: ago(8), paid_at: state === "paid" ? ago(8) : null },
  },
});

interface Screen {
  readonly at: string;
  readonly over?: Partial<Fake>;
  readonly added?: Added;
  /** Resend pressed, and the link answered as not texted. */
  readonly isRefused?: true;
}
const closed = (over: Partial<Fake>): Screen => ({ at: "done", over });
/** The close of a visit whose hair patch is paid by a link. */
const linked = (over: object): Screen =>
  closed({
    ...{ type: "consultation", oneVisit: true, clientChoice: { product: "natural" } },
    paymentLink: { ...LINK, ...over },
  });
const demo = (state: "not_sent" | "sent" | "paid" | "closed") =>
  closed({ type: "consultation", advance: { ...ADVANCE, state, ...(state === "sent" ? { url: LINK.url } : {}) } });
const row = (over: Partial<Added>): Screen => ({ at: "plan", added: added(over) });

/** Each state, under the words it says. */
const STATES: readonly (readonly [string, string, Screen])[] = [
  ["the link, sent", payment.notPaid, linked({})],
  ["the link, paid", payment.paid, linked({ paid: true })],
  ["the link, closed", payment.closed, linked({ closed: true })],
  ["the link, refused", advance.notSent, { ...linked({}), isRefused: true }],
  ["the link, not made", payment.notMade, { at: "plan", over: changed(120_000, { ...LINK, url: null }) }],
  ["the advance, not sent", advance.notSent, demo("not_sent")],
  ["the advance, sent", payment.notPaid, demo("sent")],
  ["the advance, paid", payment.paid, demo("paid")],
  ["the advance, closed", payment.closed, demo("closed")],
  ["an add-on, waiting", steps.addOns.waiting, row({ agreed: false })],
  ["an add-on, agreed", steps.addOns.agreed, row({})],
  ["an add-on, sent", steps.addOns.notPaid, row({ link: { url: LINK.url, sent: true, paid: false } })],
  ["an add-on, paid", steps.addOns.paid, row({ link: { url: LINK.url, sent: true, paid: true } })],
  ["an add-on, booked and free", steps.addOns.booked, row({ from: "booking", price: 0 })],
  ["the change, sent", ownPatch.linkSent, { at: "checklist", over: changed(120_000, LINK) }],
  ["the change, not made", ownPatch.linkNotMade, { at: "checklist", over: changed(120_000, { ...LINK, url: null }) }],
  ["the change, free", ownPatch.free, { at: "checklist", over: changed(0, null) }],
  ["the fit, paid", fitApproval.paid, { at: "piece", over: approved("paid") }],
  ["the fit, free", fitApproval.free, { at: "piece", over: approved("free") }],
];

for (const language of ["en", "hi"] as const)
  for (const part of [0, 1, 2])
    test(`says where money and a send stand on one line, ${String(part + 1)} of 3, in ${language}`, async ({
      page,
    }) => {
      await page.addInitScript((to) => {
        window.localStorage.setItem("mm-tech-language", to);
      }, language);
      const fake = await fakeTech(page);
      const addOns = await fakeAddOns(page, fake, [DYE], []);
      await page.route(`**/api/tech/jobs/${JOB_ID}/payment-link/resend`, (route) =>
        route.fulfill({ json: { outcome: "not_texted" } }),
      );
      const plain = { ...fake };
      const wrong: string[] = [];
      for (const [name, words, { at, over, added: one, isRefused }] of STATES.filter((_, at) => at % 3 === part)) {
        Object.assign(fake, plain, { type: "service", paymentLink: null }, over);
        addOns.added = one === undefined ? [] : [one];
        startedThrough(fake, ...(at === "done" ? [...TO_CLOSE, "outcome" as const] : (["before_photos"] as const)));
        if (at === "done") fake.progress = { ...fake.progress, outcome: "done" };
        await page.setViewportSize({ width: 390, height: 844 });
        // Twice: the card the phone kept, which is drawn first, is then this one's.
        await page.goto(`/jobs/${JOB_ID}/${at}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const say = (each: string) => (language === "hi" ? toHindi(each) : each);
        // The state alone: not what to do next, a sentence after it, nor what it is of, before spaces that hold it.
        const [state = ""] = say(words).split(/(?<=[.।]) /);
        const whole = state.split(" ").find((held) => held.includes("\u00a0")) ?? state;
        if (at === "piece") await page.getByRole("radio").nth(1).click();
        if (isRefused === true) await page.getByRole("button", { name: say(payment.resend), exact: true }).click();
        await expect(page.locator("main").getByText(whole).first()).toBeVisible();
        for (const width of [320, 360, 390])
          for (const zoom of [1, 1.3]) {
            await page.setViewportSize({ width, height: 844 });
            // As this machine draws the letters, then the state 8 and 24 px wider: another's fonts are wider than these.
            // At 24 the letters have taken the 16 px to spare: whole and inside is what is asked.
            for (const wider of [0, 8, 24]) {
              const spacing = `${String(wider / zoom / whole.length)}px`;
              await page.evaluate(
                ([larger, apart]) => {
                  document.documentElement.style.setProperty("zoom", larger);
                  document.documentElement.style.setProperty("letter-spacing", apart);
                },
                [String(zoom), spacing] as const,
              );
              for (const what of await wrongWith(page, whole, wider === 24 ? 0 : 15.5))
                wrong.push(
                  `${name}, ${String(width)} px at ${String(zoom * 100)}%, ${String(wider)} px wider: "${whole}" ${what}`,
                );
            }
          }
      }
      expect(wrong).toEqual([]);
    });
