// Whoever writes to our number, beside their chat (apps/ops/src/care/; docs/decisions/0396-whoever-writes-is-a-lead.md):
// since when they are a lead and what made them one, "Not a client" pressed and taken back, and their number wherever
// they have given no name. Every name, number and message is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RECORD } from "../../e2e/ops/fixtures/clients.ts";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import type { ChatThread, Conversation } from "../../apps/ops/src/care/care-api.ts";
import { MessagesScreen } from "../../apps/ops/src/care/MessagesScreen.tsx";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { NO_NAME_OR_NUMBER, NO_NUMBER } from "../../apps/ops/src/content/common.ts";
import { calledOf } from "../../apps/ops/src/lib/called.ts";
import { forgetClients, recentClients, rememberClient } from "../../apps/ops/src/lib/client-search.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { contractChecked } from "./contract-fetch.ts";
import { ARJUN, STRANGER } from "./ops-messages-fixtures.ts";
import { answered } from "./render-hook.ts";
import { SAID } from "../../packages/ui/words.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();
/** What the message at the foot of the window says. */
const said = () => document.querySelector("[data-messages]")?.textContent;

const { notAClient, panel, thread } = copy;

const NIKHIL: Conversation = {
  ...ARJUN,
  id: "0f1a2b3c-4d5e-4f60-8172-839405162738",
  person: { id: "22222222-2222-4222-8222-222222222222", name: "Nikhil Rao" },
  mobile: "+919810000002",
  not_a_client: false,
  last_line: "Do you come to Sector 57?",
};
const NUMBER = "+91 98100 00002";

let page: HTMLDivElement;
let root: Root;
let list: Conversation[];
/** Nikhil's chat as the API holds it. */
let held: Conversation;
let posted: { path: string; body: unknown }[];
let phone: boolean;
/** Whether they have left their number on the site since, which their record then says. */
let didMore: boolean;
/** What marking answers: done, refused as they have done more, held until `release`, or no signal, then or since. */
let marking: "done" | "did_more" | "waits" | "no_signal";
let release: () => void;

/** One of the Care team, as someone a client may be moved to. */
const memberOf = (name: string) => ({
  email: `${name}@maneman.test`,
  on_team: true,
  name: null,
  clients: 1,
  weekly_off: [],
  leave: [],
  off_today: false,
  covered_by: null,
  on_shift_since: null,
  day_off: false,
  open_chats: 1,
  alert_devices: 1,
});

/** Until a change in the console has been heard by every part that shows it (packages/ui/useLoad.ts). */
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)));

const threadOf = (conversation: Conversation): ChatThread => ({
  conversation,
  items: [],
  close_reason: null,
  piece_report: null,
});

function mark(body: string): Response {
  if (marking === "did_more") {
    held = { ...held, not_a_client: null };
    didMore = true;
    return Response.json(
      { error: { code: "invalid_request", fields: ["not_a_client"], request_id: "r-1" } },
      { status: 400 },
    );
  }
  const { not_a_client: marked } = JSON.parse(body) as { not_a_client: boolean };
  held = marked
    ? { ...held, not_a_client: true, state: "closed", care_person: null, waiting_since: null, reply_by: null }
    : { ...held, not_a_client: false, state: "open", care_person: "asha@maneman.test" };
  list = [...(marked ? [] : [held]), ...list.filter((each) => each.id !== held.id)];
  return Response.json(threadOf(held));
}

function answer(url: string, init?: RequestInit): Promise<Response> {
  const { pathname: path } = new URL(url, "https://ops.maneman.test");
  if (marking === "no_signal" && posted.length > 0) return Promise.reject(new TypeError("Failed to fetch"));
  if (init?.method === "POST" && typeof init.body === "string") {
    const body = init.body;
    posted.push({ path, body: JSON.parse(body) as unknown });
    if (marking === "no_signal") return Promise.reject(new TypeError("Failed to fetch"));
    if (marking !== "waits") return Promise.resolve(mark(body));
    return new Promise((resolve) => {
      release = () => {
        resolve(mark(body));
      };
    });
  }
  if (path === "/api/conversations")
    return Promise.resolve(
      Response.json({ conversations: list, next_cursor: null, counts: { open: list.length, mine: 0, waiting: 0 } }),
    );
  const chat = [held, ARJUN, STRANGER].find((each) => path === `/api/conversations/${each.id}`);
  if (chat !== undefined) return Promise.resolve(Response.json(threadOf(chat)));
  if (path === `/api/clients/${NIKHIL.person?.id ?? ""}`) {
    const source = didMore ? "form" : "whatsapp";
    const lead = held.not_a_client === true ? null : { since: "2026-12-14T05:30:00.000Z", source };
    return Promise.resolve(
      Response.json({
        ...RECORD,
        id: NIKHIL.person?.id,
        stage: "lead",
        lead,
        is_lead: held.not_a_client !== true,
        not_a_client: held.not_a_client === true,
      }),
    );
  }
  if (path === "/api/care-team")
    return Promise.resolve(Response.json({ team: [memberOf("asha"), memberOf("meera")], me: "asha@maneman.test" }));
  return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
}

beforeEach(() => {
  sessionStorage.clear();
  didMore = false;
  held = NIKHIL;
  list = [held, ARJUN];
  posted = [];
  phone = false;
  marking = "done";
  window.history.replaceState(null, "", "/messages");
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === MEDIA.phone && phone,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal("fetch", contractChecked("ops", answer));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  forgetKept();
  page.remove();
  vi.unstubAllGlobals();
});

const acted = (what: () => void) =>
  act(async () => {
    what();
    await answered();
  });
const show = () =>
  acted(() => {
    root.render(createElement("main", { id: "content", tabIndex: -1 }, createElement(MessagesScreen)));
  });
const open = (chat: Conversation) => acted(() => document.getElementById(`chat-${chat.id}`)?.click());
const chatOpen = () => page.querySelector(`section[aria-label^="Chat with"]`);
const button = (words: string) =>
  [...(chatOpen()?.querySelectorAll("button") ?? [])].find((each) => each.textContent === words);
const press = () => acted(() => button(notAClient.label)?.click());
const plain = (element: Element | null | undefined): string => element?.textContent.replaceAll("\u00a0", " ") ?? "";
/** The team the client may be moved to, beside the chat. */
const moves = () => page.querySelectorAll(`aside option[value="meera@maneman.test"]`);
/** The panel beside the chat, a fact a line. */
const facts = () =>
  [...page.querySelectorAll(`dl[aria-label="${panel.title}"] dt`)].map(
    (each) => `${plain(each)}: ${plain(each.nextElementSibling)}`,
  );

describe("someone who wrote to us", () => {
  it("is a lead since the day they first wrote, by WhatsApp, above their visits", async () => {
    await show();
    await open(NIKHIL);
    expect(facts().slice(0, 3)).toEqual([
      `${panel.leadSince}: 14 Dec 2026`,
      `${panel.source}: WhatsApp`,
      expect.stringContaining(panel.next),
    ]);
  });

  it("is marked not a client, which closes the chat and leaves it open here, and is made a lead again", async () => {
    await show();
    await open(NIKHIL);
    expect(button(notAClient.label)?.getAttribute("aria-pressed")).toBe("false");
    await press();
    const path = `/api/conversations/${NIKHIL.id}/not-a-client`;
    expect(posted).toEqual([{ path, body: { not_a_client: true } }]);
    expect(document.body.textContent).toContain(notAClient.marked);
    expect(button(notAClient.label)?.getAttribute("aria-pressed")).toBe("true");
    expect(plain(chatOpen()?.querySelector("h3"))).toBe(`Nikhil Rao ${notAClient.label}`);
    // Out of the chats waiting on us, its Care person gone with the lead.
    expect(document.getElementById(`chat-${NIKHIL.id}`)).toBeNull();
    expect(facts().at(-1)).toBe(`${copy.carePerson.label}: ${panel.none}`);
    // Nor anyone to move them to.
    expect(moves()).toHaveLength(0);

    await press();
    expect(posted.at(-1)).toEqual({ path, body: { not_a_client: false } });
    expect(document.body.textContent).toContain(notAClient.aLeadAgain);
    // Back among the chats waiting on us by our own hand, so it is no news.
    expect(document.getElementById(`chat-${NIKHIL.id}`)).not.toBeNull();
    expect(plain(document.body)).not.toContain(copy.newChat("Nikhil Rao"));
    expect(moves()).not.toHaveLength(0);
    expect(plain(chatOpen()?.querySelector("h3"))).toBe("Nikhil Rao");
    expect(facts().at(-1)).toBe(`${copy.carePerson.label}: asha@maneman.test`);
  });

  it("stays a lead where they have booked since, the chat open to say so and the mark offered no more", async () => {
    phone = true;
    marking = "did_more";
    // A change an earlier test made is heard by now, so what is read again below is read for the refusal.
    await settled();
    await show();
    await open(NIKHIL);
    button(notAClient.label)?.focus();
    await press();
    expect(said()).toContain(notAClient.errors.not_a_client);
    expect(button(SAID.again)).toBeUndefined();
    // The chat, the list and the facts beside it are read again, and say what they have done since.
    await settled();
    await acted(() => undefined);
    expect(button(notAClient.label)).toBeUndefined();
    expect(document.activeElement).toBe(chatOpen()?.querySelector("h3"));
    expect(facts()[1]).toBe(`${panel.source}: ${panel.sources.form}`);
  });

  it("stays a lead where there is no signal, all that the chat showed of them still there", async () => {
    await settled();
    await show();
    await open(NIKHIL);
    const before = facts();
    marking = "no_signal";
    await press();
    await settled();
    await acted(() => undefined);
    expect(said()).toContain(notAClient.errors.unconfirmed);
    expect(button(notAClient.label)?.getAttribute("aria-pressed")).toBe("false");
    expect(facts()).toEqual(before);
    expect(moves()).not.toHaveLength(0);
  });

  it("is no news in the list once taken back, for Care who went back to it meanwhile", async () => {
    phone = true;
    await show();
    await open(NIKHIL);
    await press();
    marking = "waits";
    await press();
    await acted(() => button(copy.chats)?.click());
    await acted(() => {
      release();
    });
    expect(document.getElementById(`chat-${NIKHIL.id}`)).not.toBeNull();
    expect(plain(document.body)).not.toContain(copy.newChat("Nikhil Rao"));
  });

  it("is said to be no client among those opened this session, until the mark is taken back", async () => {
    const id = NIKHIL.person?.id ?? "";
    rememberClient({ id, name: "Nikhil Rao", stage: "lead", notAClient: false });
    await show();
    await open(NIKHIL);
    await press();
    expect(recentClients()).toEqual([{ id, name: "Nikhil Rao", stage: "lead", notAClient: true }]);
    await press();
    expect(recentClients()).toEqual([{ id, name: "Nikhil Rao", stage: "lead", notAClient: false }]);
    // One never opened this session is not put among them.
    forgetClients();
    await press();
    expect(recentClients()).toEqual([]);
  });

  it("does not come back on screen where Care went back to the list before the answer", async () => {
    phone = true;
    marking = "waits";
    await show();
    await open(NIKHIL);
    await press();
    await acted(() => button(copy.chats)?.click());
    expect(chatOpen()).toBeNull();
    await acted(() => {
      release();
    });
    expect(chatOpen()).toBeNull();
    expect(document.getElementById(`chat-${NIKHIL.id}`)).toBeNull();
  });

  it("is named by their number in the list and the chat where they have given no name", async () => {
    held = { ...NIKHIL, person: { id: NIKHIL.person?.id ?? "", name: "" } };
    list = [held, ARJUN];
    await show();
    const row = document.getElementById(`chat-${NIKHIL.id}`);
    expect(plain(row)).toMatch(/^#/);
    expect(plain(row)).toContain(NUMBER);
    await open(held);
    expect(chatOpen()?.getAttribute("aria-label")).toBe(thread.title(NUMBER));
    expect(plain(chatOpen()?.querySelector("h3 a"))).toBe(NUMBER);
  });

  it("follows a colleague's mark, the facts beside the chat and the list with its head", async () => {
    await settled();
    await show();
    await open(NIKHIL);
    expect(facts()[0]).toBe(`${panel.leadSince}: 14 Dec 2026`);
    mark(JSON.stringify({ not_a_client: true }));
    // Read again as the page comes back into view, as it is every few seconds.
    await acted(() => document.dispatchEvent(new Event("visibilitychange")));
    await settled();
    await acted(() => undefined);
    expect(button(notAClient.label)?.getAttribute("aria-pressed")).toBe("true");
    expect(plain(page.querySelector("aside"))).not.toContain(panel.leadSince);
    expect(facts().at(-1)).toBe(`${copy.carePerson.label}: ${panel.none}`);
    expect(moves()).toHaveLength(0);
    expect(document.getElementById(`chat-${NIKHIL.id}`)).toBeNull();
    expect(document.body.textContent).not.toContain(notAClient.marked);
  });

  it("keeps the mark in the chat of one whose number is someone else's now, with no way to change it", async () => {
    const id = NIKHIL.person?.id ?? "";
    const gone = { ...NIKHIL, mobile: `released:${id}`, not_a_client: true, care_person: null };
    held = { ...gone, never_wrote: true };
    list = [held];
    await show();
    await open(held);
    expect(plain(chatOpen()?.querySelector("h3"))).toBe(`Nikhil Rao ${NO_NUMBER} ${notAClient.label}`);
    expect(button(notAClient.label)).toBeUndefined();
    expect(facts().at(-1)).toBe(`${copy.carePerson.label}: ${panel.none}`);
    expect(moves()).toHaveLength(0);
    // Nor any way to reach them, which is said in the reply box's place.
    expect(plain(chatOpen())).toContain(thread.unreachable);
    expect(chatOpen()?.querySelector(`a[href^="tel:"]`)).toBeNull();
  });

  it.each([
    ["offers to close the chat of one whose number is theirs no more while it stands open", "open"],
    ["offers nothing in it once it is closed", "closed"],
  ] as const)("%s", async (_, state) => {
    held = { ...NIKHIL, mobile: `released:${NIKHIL.id}`, state };
    list = [held];
    await show();
    await open(held);
    expect(plain(chatOpen())).toContain(thread.unreachable);
    expect(chatOpen()?.querySelector("textarea")).toBeNull();
    expect(button(copy.compose.closeChat) !== undefined).toBe(state === "open");
  });

  it("draws no initials for one whose number is someone else's now", async () => {
    const id = NIKHIL.person?.id ?? "";
    held = { ...NIKHIL, person: { id, name: "" }, mobile: `released:${id}` };
    list = [held];
    await show();
    expect(plain(document.getElementById(`chat-${NIKHIL.id}`))).toContain(
      `#${NO_NAME_OR_NUMBER.replace("\u00a0", " ")}`,
    );
  });
});

it("names someone whose number is someone else's now in words, never by the mark in its place", () => {
  const released = `released:${NIKHIL.person?.id ?? ""}`;
  expect(phoneWords(released)).toBe(NO_NUMBER);
  expect(calledOf("", released)).toBe(NO_NAME_OR_NUMBER);
  expect(calledOf("Nikhil Rao", released)).toBe("Nikhil Rao");
});

it("offers no mark on a client, nor on a number nobody is known by, which says it has no record", async () => {
  list = [ARJUN, STRANGER];
  await show();
  await open(ARJUN);
  expect(button(notAClient.label)).toBeUndefined();
  await open(STRANGER);
  expect(button(notAClient.label)).toBeUndefined();
  expect(page.querySelector(`aside[aria-label="${panel.title}"]`)?.textContent).toBe(panel.noRecord);
});
