// The console's tracks of options, each on its own screen, at every width and text size (../tracks.ts). Those whose data
// only one file holds are walked there: call-kind-tests, counts, driving, flow-actions, flow-words, funnel, quality,
// supplier-claims and supply-plan.

import { expect, type Locator, type Page } from "@playwright/test";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { calls } from "../../apps/ops/src/content/calls.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { dispatch } from "../../apps/ops/src/content/dispatch.ts";
import { editing } from "../../apps/ops/src/content/flow-drawers.ts";
import { leads } from "../../apps/ops/src/content/leads.ts";
import { marketing } from "../../apps/ops/src/content/marketing.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { test } from "../support.ts";
import { trackHolds } from "../tracks.ts";
import { openClient, READ_RECORD } from "./clients-fixtures.ts";
import { open as openDispatch } from "./dispatch-fixtures.ts";
import { answer, json, signedInLocally } from "./fixtures.ts";
import { asking, ASKS, ROHIT } from "./fixtures/call-asks.ts";
import { DEMO_BOOKING, TRIES } from "./fixtures/call-kinds.ts";
import { WAITING } from "./fixtures/calls.ts";
import { ARJUN, chats, threadOf, wrote } from "./fixtures/chats.ts";
import { CLIENT, RECORD } from "./fixtures/clients.ts";
import { drafted, OPEN, wordsAsked } from "./fixtures/flows.ts";
import { KARAN, LEADS_READ_AT, leadsFound, OPEN_LEADS } from "./fixtures/leads.ts";
import { NOW, READ } from "./fixtures/marketing.ts";
import { open as openSettings } from "./settings-fixtures.ts";
import { openLow } from "./stock-on-hand-fixtures.ts";
import { detail, NO_ALERTS, open as openTasks } from "./tasks-fixtures.ts";
import { open as openTechnicians } from "./technicians-fixtures.ts";

const trackIn = (within: Page | Locator, name: string) => within.getByRole("radiogroup", { name, exact: true });

async function openFlow(page: Page, flow: typeof OPEN) {
  await answer(page, {
    "GET /api/flows/{id}": json({ flow }),
    "GET /api/message-words/{message}": (route) => json(wordsAsked(route.request().url()))(route),
  });
  await page.goto("/settings/flows/after");
}

async function adding(page: Page, kind: "message" | "call") {
  const { add } = editing;
  await openFlow(page, OPEN);
  const opener = page.getByRole("button", { name: new RegExp(`^(${add.here}: .+|${add.step})$`) }).first();
  await opener.click();
  await opener.locator("..").getByRole("button", { name: add.kinds[kind], exact: true }).click();
  return trackIn(page.getByRole("dialog", { name: add[kind] }), said.language);
}

/** Each place, and how its track comes on screen. */
const PLACES: Readonly<Record<string, (page: Page) => Promise<Locator>>> = {
  "a kind of call's versions": async (page) => {
    await answer(page, {
      "GET /api/call-kinds/{kind}": json({ kind: DEMO_BOOKING }),
      "GET /api/call-kinds/{kind}/tries": json(TRIES.none),
    });
    await page.goto(`/settings/kinds-of-call/${DEMO_BOOKING.id}`);
    return trackIn(page, callKinds.version);
  },
  "calls to review": async (page) => {
    await answer(page, { "GET /api/calls": json(WAITING) });
    await page.goto("/calls");
    return trackIn(page, calls.show);
  },
  "a client's numbers": async (page) => {
    const one = { ...ARJUN, person: { id: CLIENT.id, name: CLIENT.name } };
    const other = (id: string, over: object) => ({ ...one, id: `8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d${id}`, ...over });
    // A second number, an account of one long name, and two numbers taken off them, told apart by day and time.
    const held = [
      one,
      other("8f", { mobile: "+919810005521", second_number: true }),
      other("90", { mobile: "instagram:901000000000001", instagram: "venkatanarasimharajuvaripeta.official_" }),
      other("91", { mobile: "released:91", state: "closed" }),
      other("92", { mobile: "released:92", state: "closed" }),
    ];
    await openClient(page, `/clients/${CLIENT.id}/messages`, {
      [READ_RECORD]: json({ ...RECORD, second_numbers: ["+919810005521"] }),
      "GET /api/conversations": json(chats(held)),
      "GET /api/conversations/{id}": json(threadOf(one, [wrote(one.last_message_at, "Hello")])),
    });
    return trackIn(page, care.clientChat.numbers);
  },
  "a reply or a note": async (page) => {
    await answer(page, {
      "GET /api/conversations": json(chats([ARJUN])),
      "GET /api/conversations/{id}": json(threadOf(ARJUN, [wrote(ARJUN.last_message_at, "Hello")])),
    });
    await page.goto(`/messages#chat-${ARJUN.id}`);
    return trackIn(page, care.compose.label);
  },
  "discount codes": async (page) => {
    const { shown } = settings.discountCodes;
    await openSettings(page, "/settings/discount-codes");
    return trackIn(page, shown.label).filter({ has: page.getByRole("radio", { name: shown.uses }) });
  },
  "the dispatch board": async (page) => {
    await openDispatch(page);
    return trackIn(page, dispatch.views.label);
  },
  "a message to add": (page) => adding(page, "message"),
  "a call to add": (page) => adding(page, "call"),
  "a flow's versions": async (page) => {
    await openFlow(page, drafted());
    return trackIn(page, editing.version);
  },
  "a flow to switch off": async (page) => {
    const { turn } = editing;
    await openFlow(page, OPEN);
    await page.getByRole("button", { name: turn.off, exact: true }).click();
    return trackIn(page.getByRole("dialog", { name: turn.off }), turn.inIt(6));
  },
  "a contact logged": async (page) => {
    await page.clock.setFixedTime(LEADS_READ_AT);
    await answer(page, {
      "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
      "POST /api/leads/find": json(leadsFound(OPEN_LEADS)),
    });
    await page.goto("/leads");
    const title = leads.log.title(KARAN.name);
    await page.getByRole("button", { name: title, exact: true }).click();
    return trackIn(page.getByRole("dialog", { name: title }), leads.log.how);
  },
  "what marketing brought": async (page) => {
    await page.clock.setFixedTime(NOW);
    await answer(page, { "GET /api/growth/marketing": json(READ) });
    await page.goto("/marketing");
    return trackIn(page, marketing.brought.rows);
  },
  "stock on hand": async (page) => {
    await openLow(page);
    return trackIn(page, stock.show.label);
  },
  "a call asked for": async (page) => {
    await openTasks(page, ASKS, NO_ALERTS, asking().answers);
    return trackIn(await detail(page, ROHIT.name), said.language);
  },
  "the technicians' period": async (page) => {
    await openTechnicians(page);
    return trackIn(page, technicians.work.over);
  },
};

/**
 * Where a screen's own columns leave its track no room at one width and text size, and where its words keep closer to
 * their sides: the longest day on a phone's board, clear of its arrows.
 */
const APART: Readonly<Record<string, { readonly roomless?: string; readonly side?: number }>> = {
  "a reply or a note": { roomless: "1440 at 2" },
  "a kind of call's versions": { roomless: "320 at 2" },
  "the dispatch board": { side: 4 },
};

/** Draws the lighter weight with the heavier's letters and the heavier with the lighter's, in the page's own rules. */
const swapWeights = (page: Page) =>
  page.evaluate(() => {
    const other: Readonly<Record<string, string>> = { "500": "600", "600": "500" };
    for (const rule of [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const weight = other[rule.style.getPropertyValue("font-weight")];
      if (weight !== undefined) rule.style.setProperty("font-weight", weight);
    }
  });

/**
 * How much wider the track's words are at the lighter weight than at the heavier, drawn large: at the track's own size a
 * browser of whole-pixel letters, as CI's is, may draw both the same.
 */
const lighterIsWiderBy = (track: Locator) =>
  track.evaluate(async (node) => {
    const pen = document.createElement("canvas").getContext("2d");
    if (pen === null) throw new Error("no words can be measured");
    const wide = async (weight: number) => {
      const font = `${String(weight)} 100px ${getComputedStyle(node).fontFamily}`;
      await document.fonts.load(font);
      pen.font = font;
      return pen.measureText(node.textContent).width;
    };
    return (await wide(500)) - (await wide(600));
  });

test("a track holds its words whichever of their two weights is the wider", async ({ page }) => {
  await answer(page, {
    "GET /api/call-kinds/{kind}": json({ kind: DEMO_BOOKING }),
    "GET /api/call-kinds/{kind}/tries": json(TRIES.none),
  });
  await page.goto(`/settings/kinds-of-call/${DEMO_BOOKING.id}`);
  const track = trackIn(page, callKinds.version);
  await expect(track).toBeVisible();
  expect(await lighterIsWiderBy(track)).toBeLessThan(0);
  await swapWeights(page);
  for (const option of await track.getByRole("radio").all()) {
    await option.click();
    await expect(option).toBeChecked();
    await trackHolds(track, `with "${(await option.textContent()) ?? ""}" chosen`, { widths: [390, 1440] });
    expect(await lighterIsWiderBy(track)).toBeGreaterThan(0);
  }
});

for (const [what, opened] of Object.entries(PLACES))
  test(`the track of ${what} holds its words`, async ({ page }) => {
    await trackHolds(await opened(page), what, APART[what]);
  });
