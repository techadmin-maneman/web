// Every message in the chat, and the priority ones first (apps/ops/src/care/;
// docs/decisions/0388-every-message-in-the-chat.md): the list in its two parts, what we sent in full with its buttons,
// the buttons the client pressed, a client who has never written, and the chat a link names opened on the page already
// open; on a phone, the chat in the list's place and the way back. Every name, number and message is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import type { ChatThread, Conversation, ThreadItem } from "../../apps/ops/src/care/care-api.ts";
import { MessagesScreen } from "../../apps/ops/src/care/MessagesScreen.tsx";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { timeline } from "../../apps/ops/src/content/timeline.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { personPath } from "../../apps/ops/src/route.ts";
import { contractChecked } from "./contract-fetch.ts";
import { ARJUN, STRANGER } from "./ops-messages-fixtures.ts";
import { answered } from "./render-hook.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

const { thread } = copy;

const NIKHIL: Conversation = {
  ...ARJUN,
  id: "0f1a2b3c-4d5e-4f60-8172-839405162738",
  person: { id: "22222222-2222-4222-8222-222222222222", name: "Nikhil Rao" },
  mobile: "+919810000002",
  priority: "asked_for_person",
  last_line: "Talk to us",
};

/** A client we have only written to: nothing of theirs, and our own message as the chat's last line. */
const VIVEK: Conversation = {
  ...ARJUN,
  id: "1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9",
  person: { id: "33333333-3333-4333-8333-333333333333", name: "Vivek Nair" },
  mobile: "+919810000003",
  state: "closed",
  never_wrote: true,
  last_line: "Hi Vivek, you’re booked.",
  waiting_since: null,
  reply_by: null,
};

const auto = (fields: Partial<Extract<ThreadItem, { kind: "auto" }>>): ThreadItem => ({
  kind: "auto",
  at: "2026-09-20T04:00:00.000Z",
  message: "visit_reminder",
  text: "Hi Arjun, see you tomorrow.",
  buttons: [],
  state: "sent",
  delivered_at: null,
  read_at: null,
  ...fields,
});

let page: HTMLDivElement;
let root: Root;
let list: Conversation[];
let next: string | null;
let items: ThreadItem[];
/** Whether a chat opened is still being read, or cannot be. */
let reading: "answers" | "waits" | "fails";
let waited: (() => void)[];
let phone: boolean;

function answer(url: string): Promise<Response> {
  const path = new URL(url, "https://ops.maneman.test").pathname;
  if (path === "/api/conversations")
    return Promise.resolve(
      Response.json({ conversations: list, next_cursor: next, counts: { open: list.length, mine: 0, waiting: 0 } }),
    );
  const conversation = [ARJUN, NIKHIL, STRANGER, VIVEK].find((each) => path === `/api/conversations/${each.id}`);
  if (conversation === undefined || reading === "fails")
    return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
  const chat: ChatThread = { conversation, items, close_reason: null, piece_report: null };
  if (reading === "answers") return Promise.resolve(Response.json(chat));
  // Answered as the test ends: a read still out is shared with the next that asks the same.
  return new Promise((resolve) => {
    waited.push(() => {
      resolve(Response.json(chat));
    });
  });
}

beforeEach(() => {
  // 11:00 am in India, 21 September 2026.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-09-21T05:30:00.000Z") });
  list = [NIKHIL, ARJUN, STRANGER];
  next = null;
  items = [];
  reading = "answers";
  waited = [];
  phone = false;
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

afterEach(async () => {
  for (const answerNow of waited) answerNow();
  await answered();
  act(() => {
    root.unmount();
  });
  forgetKept();
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function show() {
  act(() => {
    // The page scrolls inside the frame's own region.
    root.render(createElement("main", { id: "content", tabIndex: -1 }, createElement(MessagesScreen)));
  });
  await answered();
}

const rowOf = (chat: Conversation) => document.getElementById(`chat-${chat.id}`);
const open = async (chat: Conversation) => {
  await act(async () => {
    rowOf(chat)?.click();
    await answered();
  });
};
const plain = (element: Element | null | undefined): string => element?.textContent.replaceAll("\u00a0", " ") ?? "";
const titles = () =>
  [...page.querySelectorAll("h3")].map((each) => plain(each)).filter((each) => /^(Priority|Others)/.test(each));
const chatOpen = () => page.querySelector(`section[aria-label^="Chat with"]`);
/** Each line of the chat open, its words run together. */
const lines = () => [...(chatOpen()?.querySelectorAll("ol > li") ?? [])].map(plain);
const backButton = () =>
  [...(chatOpen()?.querySelectorAll("button") ?? [])].find((each) => each.textContent === copy.chats);

describe("the list of chats", () => {
  it("puts the priority ones first, counted, each with why beside the name", async () => {
    await show();
    expect(titles()).toEqual(["Priority 1", "Others 2"]);
    const [priority, others] = [...page.querySelectorAll("ul")];
    expect(priority?.getAttribute("aria-label")).toBe(copy.parts.priority);
    expect(priority?.textContent).toContain(`Nikhil Rao ${copy.why.asked_for_person}`);
    expect(priority?.textContent).not.toContain("Arjun Mehta");
    expect(others?.textContent).toContain("Arjun Mehta");
  });

  it("is one list, with no titles, where every chat is a priority or none is", async () => {
    list = [ARJUN, STRANGER];
    await show();
    expect(titles()).toEqual([]);
    expect(page.querySelector(`ul[aria-label="${copy.chats}"]`)?.children).toHaveLength(2);
  });

  it("leaves the others uncounted while older ones are still to be shown", async () => {
    next = "2026-09-20T05:12:00.000Z_1";
    await show();
    expect(titles()).toEqual(["Priority 1", "Others"]);
  });

  it("gives the last line of a client who never wrote as our message, by its name where its words were not kept", async () => {
    list = [VIVEK, { ...STRANGER, never_wrote: true, last_line: null, last_message: "upi_received" }];
    await show();
    expect(rowOf(VIVEK)?.textContent).toContain(VIVEK.last_line);
    expect(rowOf(STRANGER)?.textContent).toContain("UPI received");
  });
});

describe("a chat", () => {
  it("holds what we sent in full with its buttons, and the button they pressed as theirs, a day at a time", async () => {
    items = [
      auto({ at: "2025-12-30T04:00:00.000Z", text: null, message: "payment_receipt" }),
      auto({ buttons: ["I’ll be home", "Move it"], delivered_at: "2026-09-20T04:00:05.000Z" }),
      auto({ at: "2026-09-21T04:30:00.000Z", message: "menu", text: "How can we help?", state: "failed" }),
      { kind: "press", at: "2026-09-21T04:35:00.000Z", button: "talk", text: "Talk to us" },
      auto({ at: "2026-09-21T05:00:00.000Z", message: "login_code", text: "Login code sent", state: "queued" }),
    ];
    await show();
    await open(ARJUN);
    expect(lines()).toEqual([
      "Tue 30 Dec 2025",
      "Automatic · Payment receipt · 9:30 am",
      "Sun 20 Sep",
      "Hi Arjun, see you tomorrow.I’ll be homeMove itAutomatic · Visit reminder · 9:30 am · delivered",
      thread.today,
      "How can we help?Automatic · Menu · 10:00 am · not delivered",
      "Talk to usArjun · button · 10:05 am",
      "Login code sentAutomatic · Login code · 10:30 am · waiting to send",
    ]);
    // "delivered" never alone on a line, where it would say the opposite.
    expect(chatOpen()?.textContent).toContain("not\u00a0delivered");
    // Nor how far a message got on a line without its time.
    expect(chatOpen()?.textContent).toContain("am\u00a0·\u00a0delivered");
  });

  it("has the calls they made to us in their place, each the way to their Timeline", async () => {
    const about = { passed: null, told_problem: false, new_lead: false, led_to: [] as never[], visit: null };
    const toUs = { kind: "call_to_us", ...about } as const;
    items = [
      {
        ...{ ...toUs, id: "55555555-5555-4555-8555-555555555501", at: "2026-09-21T04:30:00.000Z", result: "done" },
        ...{ told_problem: true, seconds: 130, text: "The front edge lifts since the gym." },
      },
      {
        ...{ ...toUs, id: "55555555-5555-4555-8555-555555555502", at: "2026-09-21T04:40:00.000Z" },
        ...{ result: "hung_up", seconds: 0, text: null },
      },
      ...[[], [{ group: "asked_for_person" as const, open: true }]].map((led_to, nth) => ({
        ...{ ...toUs, led_to, id: `55555555-5555-4555-8555-55555555551${String(nth)}` },
        ...{ at: `2026-09-21T04:5${String(nth)}:00.000Z`, seconds: 20, text: "Wants no more calls." },
        result: "asked_not_to_be_called" as const,
      })),
    ];
    await show();
    await open(ARJUN);
    expect(lines()).toEqual([
      thread.today,
      "Called us, told us of a problem · 10:00 am · 2 min 10 secThe front edge lifts since the gym.",
      "Called us, hung up · 10:10 am",
      `Called us, asked not to be called · 10:20 am · 20 sec${timeline.call.stopped}`,
      "Called us, asked not to be called · 10:21 am · 20 secWants no more calls.",
    ]);
    const ways = [...(chatOpen()?.querySelectorAll("ol a") ?? [])].map((each) => each.getAttribute("href"));
    expect(ways).toEqual(Array<string>(4).fill(personPath(ARJUN.person?.id ?? "")));
  });

  it("says why it comes first beside the name, how long it has waited, and when our reply is due today", async () => {
    await show();
    await open(NIKHIL);
    expect(plain(chatOpen()?.querySelector("h3"))).toBe(`Nikhil Rao ${copy.why.asked_for_person}`);
    expect(plain(chatOpen()?.querySelector("header p"))).toBe("Waiting on us · 18 min · reply by 11:42 am");
  });

  it("names the day a reply is due where it is not today", async () => {
    list = [{ ...ARJUN, reply_by: "2026-09-22T04:30:00.000Z" }];
    reading = "waits";
    await show();
    expect(plain(chatOpen()?.querySelector("header p"))).toContain("reply by Tue 22 Sep, 10:00 am");
  });

  it("keeps its head while it is read, and where it cannot be", async () => {
    reading = "waits";
    await show();
    expect(plain(chatOpen()?.querySelector("h3"))).toContain("Nikhil Rao");
    expect(chatOpen()?.textContent).not.toContain(copy.compose.closeChat);
    reading = "fails";
    await open(ARJUN);
    expect(plain(chatOpen()?.querySelector("h3"))).toContain("Arjun Mehta");
  });

  it("draws a technician’s initials though no client is on their number, and none for an account’s name", async () => {
    const technician = { id: "88000000-0000-4000-8000-000000000001", name: "Imran Qureshi" };
    const account = { ...ARJUN, person: null, mobile: "instagram:901", instagram: "rahul.verma" };
    list = [{ ...STRANGER, technician }, account];
    await show();
    expect(rowOf(STRANGER)?.textContent).toMatch(/^IQ/);
    expect(rowOf(account)?.textContent).toMatch(/^#rahul\.verma/);
  });

  it("offers a call in place of a reply to a client who has never written", async () => {
    list = [VIVEK, ARJUN];
    items = [auto({ text: VIVEK.last_line })];
    await show();
    await open(VIVEK);
    expect(chatOpen()?.textContent).toContain(thread.notWritten);
    const call = chatOpen()?.querySelector(`a[href="tel:${VIVEK.mobile}"]`);
    expect(call?.textContent).toBe(clients.callLabel("Vivek Nair", phoneWords(VIVEK.mobile)));
    expect(chatOpen()?.querySelector("textarea")).toBeNull();
    await open(ARJUN);
    expect(chatOpen()?.textContent).not.toContain(thread.notWritten);
    expect(chatOpen()?.querySelector("textarea")).not.toBeNull();
  });
});

it("keeps the keyboard on the views as arrows go along them, and the search as it stood", async () => {
  await show();
  const chips = [...page.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const search = page.querySelector('form[role="search"] input');
  chips[0]?.focus();
  for (const at of [1, 2]) {
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
      await answered();
    });
    // The same chip as before the view was read, so a quick second tap there is on nothing new.
    expect(document.activeElement).toBe(chips[at]);
  }
  expect(chips[2]?.getAttribute("aria-checked")).toBe("true");
  expect(page.querySelector('form[role="search"] input')).toBe(search);
  expect(rowOf(ARJUN)).not.toBeNull();
});

describe("a chat a link names", () => {
  it("opens on the page already open, and again for the next link", async () => {
    await show();
    for (const chat of [ARJUN, VIVEK]) {
      await act(async () => {
        window.history.pushState(null, "", `/messages#chat-${chat.id}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
        await answered();
      });
      expect(plain(chatOpen()?.querySelector("h3"))).toBe(chat.person?.name ?? "");
      expect(window.location.hash).toBe("");
    }
  });
});

describe("on a phone", () => {
  beforeEach(() => {
    phone = true;
  });

  const inbox = () => page.querySelector("[data-open]");

  it("lists first, then draws the chat in the list's place, Back first, and returns to the chat's row", async () => {
    await show();
    expect(chatOpen()).toBeNull();
    expect(inbox()).toBeNull();
    await open(ARJUN);
    expect(inbox()).not.toBeNull();
    expect(document.activeElement).toBe(backButton());
    await act(async () => {
      backButton()?.click();
      await answered();
    });
    expect(inbox()).toBeNull();
    expect(chatOpen()).toBeNull();
    expect(document.activeElement).toBe(rowOf(ARJUN));
  });

  it("returns to the list on the phone's own Back, and stays on Messages", async () => {
    await show();
    await open(ARJUN);
    await act(async () => {
      const stepped = new Promise((resolve) => {
        window.addEventListener("popstate", resolve, { once: true });
      });
      window.history.back();
      await stepped;
      await answered();
    });
    expect(inbox()).toBeNull();
    expect(window.location.pathname).toBe("/messages");
  });

  it("has Back while the chat is read, and where it cannot be", async () => {
    reading = "waits";
    await show();
    await open(ARJUN);
    expect(backButton()).toBeDefined();
    reading = "fails";
    await act(async () => {
      backButton()?.click();
      await answered();
    });
    await open(NIKHIL);
    expect(backButton()).toBeDefined();
  });
});

describe("a chat new to the list", () => {
  const readAgain = async () => {
    await act(async () => {
      // A list in view is read again as the page comes back into sight.
      document.dispatchEvent(new Event("visibilitychange"));
      await answered();
    });
  };

  it("is said as it comes, and not where it is only a message of ours going out", async () => {
    list = [ARJUN];
    await show();
    list = [ARJUN, VIVEK];
    await readAgain();
    expect(rowOf(VIVEK)).not.toBeNull();
    expect(document.body.textContent).not.toContain(copy.newChat("Vivek Nair"));
    list = [{ ...VIVEK, never_wrote: false, last_line: "Is Sunday free?" }, ARJUN];
    await readAgain();
    expect(document.body.textContent).toContain(copy.newChat("Vivek Nair"));
  });
});
