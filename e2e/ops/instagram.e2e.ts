// A chat on Instagram (docs/decisions/0414-instagram-in-the-inbox.md): named by its account, with Instagram's mark; its
// account linked to a client, or saved as someone new; and answered there in words alone. Every name, account and number
// is made up.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { changedBy, jpeg } from "./answer.ts";
import { answer, CLIENT, fails, json, NEW_RECORD, RECORD, signedInLocally, type Answers } from "./fixtures.ts";
import { ARJUN, chats, ON_INSTAGRAM, threadOf, wrote, type Conversation, type ThreadItem } from "./fixtures/chats.ts";
import { clientRoutes, FOUND, READ_RECORD } from "./clients-fixtures.ts";
import { holding } from "./fixtures/whoami.ts";
import { pageWidth } from "./page-width.ts";
import { DISMISS } from "../../packages/ui/words.ts";

const words = copy.instagram;
const NOW = new Date("2026-12-14T06:10:00.000Z");
const SAID = [
  wrote("2026-12-14T05:36:00.000Z", "Hi, just saw the Active reel"),
  wrote("2026-12-14T05:38:00.000Z", "Can I swim with it?"),
];
const LINK = "POST /api/conversations/{id}/client";
const UNLINK = "POST /api/conversations/{id}/client/unlink";
const THEIRS: Conversation = { ...ON_INSTAGRAM, person: { id: CLIENT.id, name: CLIENT.name }, lead: true };
/** A client who has given no name. */
const NAMELESS: Conversation = { ...THEIRS, person: { id: CLIENT.id, name: "" } };
const linkedTo = (chat: Conversation, known = false) => json({ ...threadOf(chat, SAID), number_known: known });

/** The inbox with the one chat, as a write leaves it for the reads after it. */
async function open(page: Page, over: Answers = {}, chat = ON_INSTAGRAM) {
  const kept = { chat };
  await page.clock.setFixedTime(NOW);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon"]),
    "GET /api/message-alerts": json({ rings: true, priority: [], waiting: 1, urgent: false, push_key: null }),
    "GET /api/conversations": (route) => json(chats([kept.chat], { open: 1, mine: 0, waiting: 0 }))(route),
    "GET /api/conversations/{id}": (route) => json(threadOf(kept.chat, SAID))(route),
    "GET /api/quick-replies": json({ replies: [] }),
    "GET /api/clients/{id}": json(NEW_RECORD),
    "GET /api/clients/{id}/usage": json({ measured: false, cohorts: [], actions: [], person_url: null }),
    "GET /api/conversations/{id}/report-photos": json({ photos: [] }),
    "POST /api/clients/find": json({ clients: [FOUND], more: false }),
    [LINK]: (route) => {
      kept.chat = THEIRS;
      return linkedTo(THEIRS)(route);
    },
    [UNLINK]: (route) => {
      kept.chat = ON_INSTAGRAM;
      return json(threadOf(ON_INSTAGRAM, SAID))(route);
    },
    ...over,
  });
  await page.goto("/messages");
  return kept;
}

const side = (page: Page) => page.getByRole("complementary", { name: copy.panel.title });
const chat = (page: Page, who: string) => page.getByRole("region", { name: copy.thread.title(who) });

test("names the chat by its account, with Instagram’s mark, and takes words alone", async ({ page }) => {
  await open(page);
  const row = page.getByRole("button", { name: /^rahul\.verma/ });
  await expect(row).toContainText(words.mark);
  const thread = chat(page, "rahul.verma");
  await expect(thread.getByRole("heading", { level: 3 })).toContainText(words.mark);
  await expect(thread.getByText("rahul.verma · 11:08 am")).toBeVisible();
  // No call, no number, no photograph, and nobody to mark not a client.
  await expect(thread.getByText(/No number/)).toHaveCount(0);
  await expect(thread.getByText(copy.compose.addPhoto)).toHaveCount(0);
  await expect(thread.getByRole("button", { name: copy.notAClient.label })).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  const box = thread.getByRole("textbox", { name: copy.compose.label });
  const send = thread.getByRole("button", { name: copy.compose.send, exact: true });
  // Instagram counts bytes, and a Hindi letter is three.
  await box.fill("अ".repeat(334));
  await expect(thread.getByText(words.tooLong)).toBeVisible();
  await expect(send).toBeDisabled();
  await box.fill("अ".repeat(333));
  await expect(thread.getByText(words.tooLong)).toHaveCount(0);
  await expect(send).toBeEnabled();
});

test("takes the keyboard nowhere as it opens, and keeps a long account clear of the buttons", async ({ page }) => {
  const long = { ...ON_INSTAGRAM, instagram: "venkatanarasimharajuvaripeta.official_" };
  await open(page, {}, long);
  await expect(side(page).getByLabel(words.name)).toBeVisible();
  await expect(page.getByRole("main").locator(":focus")).toHaveCount(0);
  // Instagram's mark on the account's own line, which shortens for it, both clear of the row's arrow.
  const row = page.getByRole("button", { name: /^venkatanarasimha/ });
  const mark = row.locator("span", { hasText: new RegExp(`^${words.mark}$`) }).locator("svg");
  const [account, arrow] = [row.getByText(long.instagram), row.locator("svg").last()];
  await expect(row.locator("svg")).toHaveCount(2);
  const [at, beside, end] = [await account.boundingBox(), await mark.boundingBox(), await arrow.boundingBox()];
  expect(beside?.y).toBeGreaterThanOrEqual(at?.y ?? Infinity);
  expect((beside?.y ?? 0) + (beside?.height ?? 0)).toBeLessThanOrEqual((at?.y ?? 0) + (at?.height ?? 0) + 1);
  expect((at?.x ?? Infinity) + (at?.width ?? 0)).toBeLessThanOrEqual(beside?.x ?? 0);
  expect((beside?.x ?? Infinity) + (beside?.width ?? 0)).toBeLessThanOrEqual(end?.x ?? 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole("button", { name: /^venkatanarasimha/ }).click();
  const head = chat(page, long.instagram).getByRole("heading", { level: 3 });
  const close = chat(page, long.instagram).getByRole("button", { name: copy.compose.closeChat, exact: true });
  const [name, button] = [await head.boundingBox(), await close.boundingBox()];
  expect((name?.x ?? 0) + (name?.width ?? 0)).toBeLessThanOrEqual(button?.x ?? 0);
  expect(await head.evaluate((each) => each.scrollWidth <= each.clientWidth)).toBe(true);
});

// An account that just fills the head's line left the mark alone beneath it.
for (const account of ["rahul.verma.hair.gurgaon", "venkatanarasimharajuvaripeta.official_"])
  test(`keeps Instagram’s mark beside ${account} in a phone’s head`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, {}, { ...ON_INSTAGRAM, instagram: account });
    await page.getByRole("button", { name: new RegExp(`^${account.slice(0, 12)}`) }).click();
    const head = chat(page, account).getByRole("heading", { level: 3 });
    const [name, mark] = [
      await head.getByText(account, { exact: true }).boundingBox(),
      await head.locator("svg").boundingBox(),
    ];
    expect(mark?.x).toBeCloseTo((name?.x ?? 0) + (name?.width ?? 0) + 8, 0);
    expect(mark?.y).toBeGreaterThanOrEqual(name?.y ?? Infinity);
    expect((mark?.y ?? 0) + (mark?.height ?? 0)).toBeLessThanOrEqual((name?.y ?? 0) + (name?.height ?? 0) + 1);
  });

test("says the others are on Instagram beneath the photo it has of several, and only there", async ({ page }) => {
  const photo = { id: "7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d", state: "kept", width: 960, height: 1280 } as const;
  const lost = { ...photo, id: photo.id.replace("7a", "7b"), state: "lost", width: null, height: null } as const;
  const several = (at: string, over: Partial<ThreadItem>) =>
    ({ ...wrote(`2026-12-14T05:${at}:00.000Z`, "Sent 3 photos"), ...over }) as ThreadItem;
  const items = [
    several("10", { photo: lost }),
    several("20", { kind: "out", author: "instagram", delivery: "sent" }),
    several("30", {}),
    several("40", { photo }),
  ];
  await open(page, {
    "GET /api/conversations/{id}": json(threadOf(ON_INSTAGRAM, items)),
    "GET /api/conversations/{id}/photos/{photo_id}": jpeg(readFileSync("design/assets/ba-after.jpg")),
  });
  const thread = chat(page, "rahul.verma");
  await expect(thread.getByText("Sent 3 photos", { exact: true })).toHaveCount(4);
  await expect(thread.getByText(copy.thread.photo.others)).toHaveCount(1);
  await expect(thread.getByRole("listitem").last()).toContainText(copy.thread.photo.others);
  await expect(thread.getByRole("button", { name: copy.thread.openPhoto })).toHaveCount(1);
});

test("says why a reply could not go there in Instagram’s words, not WhatsApp’s", async ({ page }) => {
  await open(page, { "POST /api/conversations/{id}/replies": fails(409, "window_closed") });
  const thread = chat(page, "rahul.verma");
  await thread.getByRole("textbox", { name: copy.compose.label }).fill("Yes, you can.");
  await thread.getByRole("button", { name: copy.compose.send, exact: true }).click();
  await expect(thread.getByText(words.reply.window_closed)).toBeVisible();
});

test("links the account to a client found as they type", async ({ page }) => {
  await open(page);
  await expect(side(page).getByRole("searchbox")).toBeVisible();
  await side(page).getByRole("searchbox").fill("rohit");
  const found = side(page).getByRole("button", { name: new RegExp(`^${CLIENT.name}`) });
  // In so narrow a column the name keeps the row's width, where they stand after their number.
  const name = await found.getByText(CLIENT.name, { exact: true }).boundingBox();
  expect(name?.height).toBeLessThan(30);
  await expect(found).toContainText(`${phoneWords(FOUND.mobile)}\u00a0· ${clients.stages[FOUND.stage]}`);
  await found.click();
  expect(await axeViolations(page)).toEqual([]);
  const sent = page.waitForRequest((request) => request.url().endsWith("/client"));
  await side(page).getByRole("button", { name: words.linkTo, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ person_id: CLIENT.id });
  await expect(page.getByText(words.linked)).toBeVisible();
  // The chat, its row and the column beside it are the client's, and the mark stays.
  await expect(chat(page, CLIENT.name).getByRole("heading", { level: 3 })).toContainText(words.mark);
  await expect(page.getByRole("button", { name: new RegExp(`^${CLIENT.name}`) })).toBeVisible();
  await expect(side(page).getByRole("searchbox")).toHaveCount(0);
  await expect(side(page)).toBeFocused();
});

test("saves whoever writes as someone new, once there is a name and a number", async ({ page }) => {
  await open(page);
  const save = side(page).getByRole("button", { name: words.save, exact: true });
  // Pressed empty, it saves nobody and goes to the name.
  await save.click();
  await expect(side(page).getByLabel(words.name)).toBeFocused();
  await expect(side(page).getByLabel(words.name)).toHaveAttribute("aria-invalid", "true");
  // The box gone to stays red, its ring with it, though the keyboard is on it.
  const name = side(page).getByLabel(words.name);
  const [edge, ring] = await name.evaluate((box) => {
    const { borderTopColor, outlineColor } = getComputedStyle(box);
    return [borderTopColor, outlineColor];
  });
  expect(ring).toBe(edge);
  await expect(side(page).getByLabel(words.mobile)).toHaveAttribute("aria-invalid", "true");
  await side(page).getByLabel(words.name).fill("Rohit Malhotra");
  await side(page).getByLabel(words.mobile).fill("98100 04417");
  await side(page).getByLabel(words.heard).selectOption("friend");
  const sent = page.waitForRequest((request) => request.url().endsWith("/client"));
  await save.click();
  expect((await sent).postDataJSON()).toEqual({ name: "Rohit Malhotra", mobile: "9810004417", heard_from: "friend" });
  await expect(page.getByText(words.saved)).toBeVisible();
});

test("takes the account off a client it was linked to by mistake, and offers to link it again", async ({ page }) => {
  await open(page, {}, THEIRS);
  const opener = side(page).getByRole("button", { name: words.unlink.open(CLIENT.name) });
  const drawer = page.getByRole("dialog", { name: words.unlink.open(CLIENT.name) });
  await opener.click();
  await expect(drawer.getByRole("button", { name: words.unlink.go, exact: true })).toBeVisible();
  expect(await axeViolations(page, (axe) => axe.include("dialog"))).toEqual([]);
  await drawer.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
  await expect(opener).toBeFocused();
  await opener.click();
  const sent = page.waitForRequest((request) => request.url().endsWith("/client/unlink"));
  await drawer.getByRole("button", { name: words.unlink.go, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ person_id: CLIENT.id });
  // Said on the page, not in the drawer, which goes.
  await expect(page.getByText(words.unlink.done)).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await expect(chat(page, "rahul.verma")).toBeVisible();
  await expect(side(page).getByRole("searchbox")).toBeVisible();
  await expect(side(page)).toBeFocused();
});

for (const form of [words.unlink.open(CLIENT.name), copy.remedy.open])
  test(`puts “${form}” away where a colleague links the chat to somebody else meanwhile`, async ({ page }) => {
    await page.clock.install({ time: NOW });
    const kept = await open(page, {}, THEIRS);
    await side(page).getByRole("button", { name: form, exact: true }).click();
    await expect(page.getByRole("dialog", { name: form })).toBeVisible();
    kept.chat = { ...THEIRS, person: { id: "22000000-0000-4000-8000-000000000077", name: "Kunal Mehta" } };
    await page.clock.fastForward(5 * 60_000);
    await expect(chat(page, "Kunal Mehta")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(side(page).getByRole("button", { name: words.unlink.open("Kunal Mehta") })).toBeVisible();
  });

test("says whose the number was where it was a client’s already, and leaves no form to press again", async ({
  page,
}) => {
  let listed: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    listed = resolve;
  });
  let linked = false;
  await open(page, {
    // The list, as slow as it likes to be read again.
    "GET /api/conversations": async (route) => {
      if (linked) await held;
      await json(chats([linked ? THEIRS : ON_INSTAGRAM], { open: 1, mine: 0, waiting: 0 }))(route);
    },
    [LINK]: (route) => {
      linked = true;
      return linkedTo(THEIRS, true)(route);
    },
  });
  // The name they go by with us, as whoever knows both would give it.
  await side(page).getByLabel(words.name).fill(CLIENT.name);
  await side(page).getByLabel(words.mobile).fill("98100 04417");
  await side(page).getByRole("button", { name: words.save, exact: true }).click();
  await expect(page.getByText(words.known(CLIENT.name))).toBeVisible();
  await expect(side(page).getByRole("button", { name: words.save, exact: true })).toHaveCount(0);
  listed();
  await expect(page.getByRole("button", { name: new RegExp(`^${CLIENT.name}`) })).toBeVisible();
});

test("names no one where a client has given no name", async ({ page }) => {
  await open(page, { [LINK]: linkedTo(NAMELESS, true) }, NAMELESS);
  await side(page).getByRole("button", { name: "Unlink from this client" }).click();
  const drawer = page.getByRole("dialog", { name: "Unlink from this client" });
  await drawer.getByRole("button", { name: words.unlink.go, exact: true }).click();
  await side(page).getByLabel(words.name).fill("Rohit");
  await side(page).getByLabel(words.mobile).fill("98100 04417");
  await side(page).getByRole("button", { name: words.save, exact: true }).click();
  await expect(page.getByText("That number is a client’s already. Linked to\u00a0them.")).toBeVisible();
});

test("tells a client’s accounts apart on their page, by name, or as an Instagram account", async ({ page }) => {
  const theirs = { id: RECORD.id, name: CLIENT.name };
  const all = [
    { ...THEIRS, person: theirs },
    { ...THEIRS, person: theirs, id: "7c000000-0000-4000-8000-000000000031", instagram: "" },
    { ...ARJUN, person: theirs, mobile: RECORD.mobile },
  ];
  await clientRoutes(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon"]),
    [READ_RECORD]: json(RECORD),
    "GET /api/conversations": json(chats(all, { open: 3, mine: 0, waiting: 0 })),
    "GET /api/conversations/{id}": json(threadOf({ ...THEIRS, person: theirs }, SAID)),
    "GET /api/quick-replies": json({ replies: [] }),
  });
  await page.goto(`/clients/${RECORD.id}/messages`);
  const tabs = page.getByRole("radiogroup", { name: copy.clientChat.numbers }).getByRole("radio");
  await expect(tabs).toHaveText([/Instagram\s· rahul\.verma/, words.unnamed, phoneWords(RECORD.mobile)]);
});

test("says a reply whose answer never came may not have gone, beneath it and as it is sent", async ({ page }) => {
  const unconfirmed = { kind: "out", author: "asha@maneman.test", delivery: "unconfirmed" } as const;
  const sent = { ...wrote("2026-12-14T06:09:00.000Z", "Yes, you can."), ...unconfirmed };
  const held = changedBy(threadOf(ON_INSTAGRAM, SAID), threadOf(ON_INSTAGRAM, [...SAID, sent]));
  await open(page, {
    "GET /api/conversations/{id}": held.read,
    "POST /api/conversations/{id}/replies": held.write,
  });
  const thread = chat(page, "rahul.verma");
  await thread.getByRole("textbox", { name: copy.compose.label }).fill("Yes, you can.");
  await thread.getByRole("button", { name: copy.compose.send, exact: true }).click();
  await expect(page.getByText(copy.compose.unconfirmedThere)).toBeVisible();
  await expect(thread.getByText(copy.thread.unconfirmed)).toBeVisible();
  await expect(thread.getByText(copy.thread.notSent, { exact: true })).toHaveCount(0);
});

test("keeps the drawer open on a refusal to unlink, and offers it to nobody who may not", async ({ page }) => {
  await open(page, { [UNLINK]: fails(503, "unavailable") }, THEIRS);
  const opener = side(page).getByRole("button", { name: words.unlink.open(CLIENT.name) });
  const drawer = page.getByRole("dialog", { name: words.unlink.open(CLIENT.name) });
  await opener.click();
  await drawer.getByRole("button", { name: words.unlink.go, exact: true }).click();
  await expect(drawer.getByRole("alert")).toHaveText(words.errors.unknown);
  await open(page, { "GET /api/whoami": holding("growth") }, THEIRS);
  await expect(chat(page, CLIENT.name)).toBeVisible();
  await expect(opener).toHaveCount(0);
});

test("says why it was refused, and keeps what was typed", async ({ page }) => {
  await open(page, { [LINK]: fails(400, "invalid_request", ["mobile"]) });
  await side(page).getByLabel(words.name).fill("Rohit");
  await side(page).getByLabel(words.mobile).fill("12345 67890");
  await side(page).getByRole("button", { name: words.save, exact: true }).click();
  await expect(side(page).getByRole("alert")).toHaveText(words.errors.mobile);
  await expect(side(page).getByLabel(words.name)).toHaveValue("Rohit");
});

test("keeps to a phone’s width, the form beneath the chat", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole("button", { name: /^rahul\.verma/ }).click();
  await expect(side(page).getByRole("searchbox")).toBeVisible();
  expect(await pageWidth(page)).toBe(390);
  expect(await axeViolations(page)).toEqual([]);
});

test("offers neither way to whoever may only read the chats", async ({ page }) => {
  await open(page, { "GET /api/whoami": holding("growth") });
  await expect(side(page).getByText(copy.panel.noRecord)).toBeVisible();
  await expect(side(page).getByLabel(words.name)).toHaveCount(0);
});
