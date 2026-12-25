// Customer Care · Messages in the console (apps/ops/src/care/; docs/decisions/0129-the-care-inbox.md,
// 0131-care-people.md, 0134-care-cover.md): the chats a view at a time, a chat opened with our automatic messages in
// it, its client moved to another Care person or a matter sent to their city, and the Care team's days off. Every name,
// number and address is made up.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CareTeamScreen,
  MessagesScreen,
  QuickRepliesScreen,
  RemediesScreen,
} from "../../apps/ops/src/care/MessagesScreen.tsx";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { RECORD } from "../../e2e/ops/fixtures/clients.ts";
import { openDialogsAsJsdomCan, pressBeside } from "./dialogs.ts";
import { Shell } from "../../apps/ops/src/frame/Shell.tsx";
import { ARJUN, IMRAN, STRANGER } from "./ops-messages-fixtures.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { chooseDays } from "./pickers.ts";

const LEAVE = { id: "7b0c8e3a-4d59-4a6b-8c7d-2e3f4a5b6c7d", from: "2026-10-20", to: "2026-10-22" };
/** Our reply in a chat: sent, read (delivered by then) or not; or refused, with WhatsApp's code. */
const ourReply = (at: string, text: string, read_at: string | null = null, refused?: string) => ({
  ...{ kind: "out", at, author: "care@maneman.test", text, delivery: refused === undefined ? "sent" : "failed" },
  ...{ delivered_at: read_at, read_at, refusal: refused === undefined ? null : { code: refused }, photo: null },
});

const LATE = {
  id: "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d",
  title: "See you soon",
  text: "Hi {name}, see you {next_visit}.",
};

const AWAITING = {
  id: "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e",
  person: { id: "11111111-1111-4111-8111-111111111111", name: "Arjun Mehta", mobile: "+919810000001" },
  ...{ visits: 2, reason: "fit_problem", note: "Edge lifting." },
  given_by: "care@maneman.test",
  given_at: "2026-09-21T05:30:00.000Z",
  state: "awaiting",
};

const said = () => [...document.body.querySelectorAll('[role="alert"]')].map((each) => each.textContent);

let page: HTMLDivElement;
let root: Root;
let asked: string[];
let posted: { path: string; body: unknown }[];
/** What deciding a remedy answers. */
let decided: () => Response | Promise<Response>;
/** The remedies the panel reads. */
let remedies: (typeof AWAITING)[];

beforeEach(() => {
  // The year its days are in, so that none of them is said with it.
  vi.useFakeTimers({ now: new Date("2026-09-21T06:00:00Z"), toFake: ["Date"] });
  decided = () => Response.json({ ok: true });
  remedies = [AWAITING];
  // The drawers open beside the page, as modal dialogs (../../packages/ui/Drawer.tsx).
  openDialogsAsJsdomCan();
  // A chat opened brings its pane into view, which jsdom cannot scroll.
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  asked = [];
  posted = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const address = new URL(url, "https://ops.maneman.test");
      asked.push(`${address.pathname}${address.search}`);
      if (init?.method === "PATCH" && typeof init.body === "string") {
        const body = JSON.parse(init.body) as Record<string, unknown>;
        posted.push({ path: address.pathname, body });
        return Promise.resolve(Response.json({ ...LATE, ...body }));
      }
      if (address.pathname.startsWith("/api/remedies/")) return Promise.resolve(decided());
      if (init?.method === "POST" && typeof init.body === "string") {
        posted.push({ path: address.pathname, body: JSON.parse(init.body) as unknown });
        if (address.pathname.endsWith("/city-matter")) return Promise.resolve(Response.json({ city: "Gurgaon" }));
        if (address.pathname === "/api/quick-replies") return Promise.resolve(Response.json(LATE));
        if (address.pathname.endsWith("/remedies"))
          return Promise.resolve(Response.json({ id: AWAITING.id, state: "given" }));
        if (address.pathname.endsWith("/care-person")) {
          return Promise.resolve(Response.json({ care_person: "ravi@maneman.test" }));
        }
        if (address.pathname === "/api/care-team/leave") return Promise.resolve(Response.json({ id: LEAVE.id }));
        if (address.pathname === "/api/care-team/move-all") return Promise.resolve(Response.json({ moved: 12 }));
        if (address.pathname.startsWith("/api/care-team/")) return Promise.resolve(Response.json({ ok: true }));
        const replied = ourReply("2026-09-21T05:20:00.000Z", "Yes, 6:00 pm works.");
        return Promise.resolve(
          Response.json({
            conversation: { ...ARJUN, state: "waiting" },
            items: [replied],
            close_reason: "billing",
            piece_report: null,
          }),
        );
      }
      if (address.pathname === "/api/care-team") {
        return Promise.resolve(
          Response.json({
            team: [
              {
                email: "ravi@maneman.test",
                on_team: true,
                name: null,
                clients: 3,
                weekly_off: [0],
                leave: [],
                off_today: false,
                covered_by: null,
                on_shift_since: "2026-09-21T03:30:00.000Z",
                day_off: false,
                open_chats: 1,
                alert_devices: 2,
              },
              {
                email: "asha@maneman.test",
                on_team: true,
                name: "Asha",
                clients: 12,
                weekly_off: [],
                leave: [LEAVE],
                off_today: true,
                covered_by: "ravi@maneman.test",
                on_shift_since: null,
                day_off: false,
                open_chats: 2,
                alert_devices: 0,
              },
            ],
            me: "ravi@maneman.test",
          }),
        );
      }
      if (address.pathname === "/api/conversations") {
        const view = address.searchParams.get("view");
        return Promise.resolve(
          Response.json({
            conversations: view === "closed" ? [] : view === "waiting" ? [IMRAN] : [ARJUN, STRANGER],
            next_cursor: null,
            counts: { open: 2, mine: 0, waiting: 1 },
          }),
        );
      }
      if (address.pathname === "/api/quick-replies") return Promise.resolve(Response.json({ replies: [LATE] }));
      if (address.pathname === "/api/remedies") return Promise.resolve(Response.json({ remedies, more: false }));
      if (address.pathname === `/api/clients/${ARJUN.person?.id ?? ""}`) {
        const [booked] = RECORD.visits.upcoming;
        const visit = { ...booked, date: "2026-09-24", starts_at: "2026-09-24T06:30:00.000Z" };
        return Promise.resolve(
          Response.json({
            ...RECORD,
            id: ARJUN.person?.id,
            name: "Arjun Mehta",
            mobile: ARJUN.mobile,
            visits: { upcoming: [visit], past: [] },
            credits: { visits: 2, earliest_expiry: null, from: [] },
          }),
        );
      }
      if (address.pathname === `/api/conversations/${IMRAN.id}`) {
        const said = {
          kind: "in",
          at: IMRAN.last_message_at,
          author: "client",
          text: IMRAN.last_line,
          delivery: null,
          delivered_at: null,
          read_at: null,
          refusal: null,
          photo: null,
        };
        return Promise.resolve(
          Response.json({ conversation: IMRAN, items: [said], close_reason: null, piece_report: null }),
        );
      }
      if (address.pathname === `/api/conversations/${STRANGER.id}`) {
        return Promise.resolve(
          Response.json({ conversation: STRANGER, items: [], close_reason: null, piece_report: null }),
        );
      }
      if (address.pathname === `/api/conversations/${ARJUN.id}`) {
        return Promise.resolve(
          Response.json({
            conversation: ARJUN,
            // The chat's open report is about a payment (docs/decisions/0259-the-issue-log.md).
            close_reason: "billing",
            piece_report: null,
            items: [
              {
                kind: "auto",
                at: "2026-09-20T04:00:01.000Z",
                message: "visit_reminder",
                text: "Hi Arjun, see you tomorrow.",
                buttons: [],
                state: "sent",
                delivered_at: "2026-09-20T04:00:05.000Z",
                read_at: null,
              },
              ourReply("2026-09-20T05:00:00.000Z", "Your visit is at 6:00 pm.", null, "131047"),
              ourReply("2026-09-20T05:10:00.000Z", "See you at 6:00 pm.", "2026-09-20T05:12:00.000Z"),
              {
                kind: "in",
                at: ARJUN.last_message_at,
                author: "client",
                text: ARJUN.last_line,
                delivery: null,
                delivered_at: null,
                read_at: null,
                refusal: null,
                photo: null,
              },
            ],
          }),
        );
      }
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const settle = () => answered();

/** What an element says, its kept spaces as any other. */
const plain = (element: Element | null | undefined): string => element?.textContent.replaceAll("\u00a0", " ") ?? "";

/** Chooses a view by its chip. */
async function view(name: keyof typeof copy.views) {
  await act(async () => {
    [...document.body.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
      // Its name, and how many it holds where it counts them.
      .find((each) => each.textContent.trim().replace(/\d+$/, "") === copy.views[name])
      ?.click();
    await answered();
  });
}

/** A chat in the list, by who it is with, as its row reads first. */
const chatButton = (who: string): HTMLButtonElement | null =>
  [...document.body.querySelectorAll<HTMLButtonElement>(`ul[aria-label="${copy.chats}"] button`)].find((each) =>
    each.textContent.includes(who),
  ) ?? null;

async function show() {
  act(() => {
    root.render(createElement(MessagesScreen));
  });
  await settle();
}

/** Care's three Settings pages, drawn together in the console's frame: the team, the remedies and the quick replies. */
async function showSettings() {
  act(() => {
    root.render(
      createElement(Shell, {
        route: { page: "settings", tab: "quick-replies" },
        children: createElement(
          Fragment,
          null,
          createElement(CareTeamScreen),
          createElement(RemediesScreen),
          createElement(QuickRepliesScreen),
        ),
      }),
    );
  });
  await settle();
}

/** The Care person among the facts beside the chat open. */
const carePersonFact = () =>
  [...document.body.querySelectorAll("dt")].find((each) => each.textContent === copy.carePerson.label)
    ?.nextElementSibling?.textContent;

describe("the Messages page", () => {
  it("lists the chats waiting on us, a number we don’t know by the number", async () => {
    await show();
    expect(asked).toContain("/api/conversations?view=open");
    expect(document.body.textContent).toContain("Arjun Mehta");
    expect(document.body.textContent).toContain(ARJUN.last_line);
    expect(document.body.textContent).toContain(phoneWords(STRANGER.mobile));
    // The open views carry how many they hold, as the redesign's chips do; Closed and All carry none.
    const chip = (name: string) =>
      [...document.body.querySelectorAll('[role="radio"]')].find((each) => each.textContent.startsWith(name));
    expect(chip(copy.views.open)?.textContent).toBe(`${copy.views.open}2`);
    expect(chip(copy.views.waiting)?.textContent).toBe(`${copy.views.waiting}1`);
    expect(chip(copy.views.closed)?.textContent).toBe(copy.views.closed);
  });

  it("opens a chat with our automatic messages in it, and how far each got", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    expect(document.body.querySelector(`section[aria-label="${copy.thread.title("Arjun Mehta")}"]`)).not.toBeNull();
    const reminder = [...document.body.querySelectorAll("li")].find((each) =>
      each.textContent.includes("Hi Arjun, see you tomorrow."),
    );
    expect(plain(reminder)).toContain(`${copy.thread.automatic} · Visit reminder · 9:30 am · ${copy.thread.delivered}`);
    const [refused, delivered] = [...document.body.querySelectorAll("li")].filter((each) =>
      each.textContent.includes("6:00 pm."),
    );
    expect(refused?.textContent).toContain(copy.thread.refused("131047"));
    expect(plain(refused)).not.toContain(` · ${copy.thread.delivered}`);
    expect(plain(delivered)).toContain(` · ${copy.thread.delivered} · ${copy.thread.read}`);
    expect(delivered?.textContent).not.toContain("Not ");
    // Beneath what they wrote, who by their first name, and when.
    expect(plain(document.body)).toContain("Arjun · ");
  });

  // The list named a technician, the chat's head and the column beside it the client sharing their number, with a line
  // on how the console works and a client's free service visits.
  it("names a technician's chat for the technician everywhere, beside their page and nothing of a client's", async () => {
    await show();
    await view("waiting");
    expect(chatButton("Imran Qureshi")?.textContent).toContain(copy.technicianName("Imran Qureshi"));
    await act(async () => {
      chatButton("Imran Qureshi")?.click();
      await answered();
    });
    const chat = document.body.querySelector(`section[aria-label="${copy.thread.title("Imran Qureshi")}"]`);
    expect(chat?.querySelector("h3")?.textContent).toBe("Imran Qureshi");
    expect(plain(chat)).toContain("Imran · ");
    const beside = document.body.querySelector(`aside[aria-label="${copy.panel.title}"]`);
    expect(beside?.querySelector('a[href="/technicians/88000000-0000-4000-8000-000000000001"]')?.textContent).toBe(
      copy.thread.technicianPage,
    );
    expect(beside?.textContent).not.toContain("Arjun");
    expect(beside?.textContent).not.toContain(copy.remedy.open);
  });

  it("shows another view when one is chosen", async () => {
    await show();
    await view("closed");
    expect(asked).toContain("/api/conversations?view=closed");
    expect(document.body.textContent).toContain(copy.none);
  });

  // Each chat's Care person sat in its row; it now stands beside the chat open, with the client.
  it("shows the chat's Care person beside it, and asks for my clients' chats as Mine", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    expect(carePersonFact()).toBe("asha@maneman.test");
    await view("mine");
    expect(asked).toContain("/api/conversations?view=mine");
  });

  it("moves the client to another of the Care team", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    expect(carePersonFact()).toBe("asha@maneman.test");
    const choice = [...document.body.querySelectorAll("select")].find((each) =>
      [...each.options].some((option) => option.value === "ravi@maneman.test"),
    );
    // Each by name alone, never a figure added to it.
    expect([...(choice?.options ?? [])].map((option) => option.textContent)).toContain(
      copy.carePerson.member("ravi@maneman.test"),
    );
    await act(async () => {
      if (choice !== undefined) {
        choice.value = "ravi@maneman.test";
        choice.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await answered();
    });
    await act(async () => {
      [...document.body.querySelectorAll("button")]
        .find((each) => each.textContent.trim() === copy.carePerson.move)
        ?.click();
      await answered();
    });
    expect(posted).toEqual([
      { path: "/api/clients/11111111-1111-4111-8111-111111111111/care-person", body: { email: "ravi@maneman.test" } },
    ]);
    expect(document.body.textContent).toContain(copy.carePerson.moved("ravi@maneman.test"));
    expect(carePersonFact()).toBe("ravi@maneman.test");
  });

  it("fills a quick reply in with the client’s first name and next visit", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    // Each quick reply is a chip over the reply box.
    const chips = document.body.querySelector(`[role="group"][aria-label="${copy.quick.pick}"]`);
    await act(async () => {
      [...(chips?.querySelectorAll("button") ?? [])].find((each) => each.textContent.trim() === LATE.title)?.click();
      await answered();
    });
    const box = [...document.body.querySelectorAll("textarea")].find((each) => each.maxLength === 4096);
    expect(box?.value).toBe("Hi Arjun, see you Thu 24 Sep, 12 pm.");
  });

  it("keeps the quick replies, adding one", async () => {
    await showSettings();
    const list = document.body.querySelector('[aria-labelledby="quick-replies"]') ?? page;
    expect(list.textContent).toContain(LATE.title);
    act(() => {
      [...document.body.querySelectorAll("button")]
        .find((each) => each.textContent.trim() === copy.quick.addOne)
        ?.click();
    });
    const title = document.body.querySelector<HTMLInputElement>('input[maxlength="60"]');
    const text = [...document.body.querySelectorAll("textarea")].find((each) => each.maxLength === 1000);
    act(() => {
      for (const [field, value] of [
        [title, "Running late"],
        [text, "Hi {name}, about 20 minutes away."],
      ] as const) {
        if (field === null || field === undefined) continue;
        const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await act(async () => {
      [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === copy.quick.add)?.click();
      await answered();
    });
    expect(posted.at(-1)).toEqual({
      path: "/api/quick-replies",
      body: { title: "Running late", text: "Hi {name}, about 20 minutes away." },
    });
  });

  // A quick reply could be added and retired, never changed.
  it("changes a quick reply in its own form, its title and words as they stand", async () => {
    await showSettings();
    act(() => {
      [...document.body.querySelectorAll("button")]
        .find((each) => each.textContent.trim() === copy.quick.change(LATE.title))
        ?.click();
    });
    const title = document.body.querySelector<HTMLInputElement>('input[maxlength="60"]');
    expect(title?.value).toBe(LATE.title);
    act(() => {
      if (title === null) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(title, "See you then");
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      [...document.body.querySelectorAll("button")]
        .find((each) => each.textContent.trim() === copy.quick.save)
        ?.click();
      await answered();
    });
    expect(posted.at(-1)).toEqual({
      path: `/api/quick-replies/${LATE.id}`,
      body: { title: "See you then", text: LATE.text },
    });
  });

  it("keeps a quick reply a name was put in, for a press beside its drawer", async () => {
    await showSettings();
    const press = (label: string) => {
      act(() => {
        [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === label)?.click();
      });
    };
    press(copy.quick.change(LATE.title));
    press(copy.quick.insertName);
    pressBeside();
    expect(document.body.querySelector("textarea")?.value.split("{name}")).toHaveLength(3);
  });

  it("gives free visits from the chat, with why", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    const press = async (label: string) => {
      await act(async () => {
        [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === label)?.click();
        await answered();
      });
    };
    await press(copy.remedy.open);
    const note = [...document.body.querySelectorAll("textarea")].find((each) => each.maxLength === 300);
    act(() => {
      if (note !== undefined) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(note, "Edge lifting.");
        note.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await press(copy.remedy.give);
    expect(posted.at(-1)).toEqual({
      path: `/api/clients/${ARJUN.person?.id ?? ""}/remedies`,
      body: { visits: 1, reason: "fit_problem", note: "Edge lifting." },
    });
    expect(document.body.textContent).toContain(copy.remedy.given(1));
  });

  it("lets a manager approve a remedy awaiting them", async () => {
    await showSettings();
    const panel = document.body.querySelector('[aria-labelledby="remedies"]') ?? page;
    expect(panel.textContent).toContain(copy.remedy.states.awaiting);
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>(`button[aria-label="${copy.remedy.approveLabel("Arjun Mehta")}"]`)
        ?.click();
      await answered();
    });
    expect(asked).toContain(`/api/remedies/${AWAITING.id}/approve`);
  });

  it("says why a remedy could not be decided, for whom, and reads the list again only when it has gone", async () => {
    // A write in a test before is read again 250 ms later (packages/ui/useLoad.ts), and nothing on the page says when.
    await new Promise((landed) => setTimeout(landed, 300));
    await showSettings();
    const press = async (label: string) => {
      await act(async () => {
        document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click();
        await answered();
      });
    };
    const reads = () => asked.filter((path) => path === "/api/remedies").length;

    decided = () => Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });
    const brought = vi.spyOn(Element.prototype, "scrollIntoView");
    await press(copy.remedy.approveLabel("Arjun Mehta"));
    const why = copy.remedy.refused("Arjun Mehta", copy.remedy.errors.unknown);
    expect(said()).toEqual([why]);
    // The row pressed may be far beneath it.
    expect(brought.mock.contexts.map((each) => (each as Element).textContent)).toContain(why);
    brought.mockRestore();
    expect(document.body.textContent).toContain(copy.remedy.states.awaiting);
    expect(reads()).toBe(1);

    decided = () => Response.json({ error: { code: "not_found", request_id: "r-2" } }, { status: 404 });
    await press(copy.remedy.declineLabel("Arjun Mehta"));
    expect(said()).toEqual([copy.remedy.refused("Arjun Mehta", copy.remedy.errors.not_found)]);
    expect(reads()).toBe(2);

    decided = () => Response.json({ ok: true });
    await press(copy.remedy.approveLabel("Arjun Mehta"));
    expect(said()).toEqual([]);
  });

  it("says both of two remedies refused at once, and neither once another is decided", async () => {
    remedies = [
      AWAITING,
      { ...AWAITING, id: AWAITING.id.replace(/^6/, "7"), person: { ...AWAITING.person, name: "Vikram Rao" } },
    ];
    await showSettings();
    const answers: ((answer: Response) => void)[] = [];
    decided = () =>
      new Promise((done) => {
        answers.push(done);
      });
    const press = async (name: string) => {
      await act(async () => {
        document.body
          .querySelector<HTMLButtonElement>(`button[aria-label="${copy.remedy.approveLabel(name)}"]`)
          ?.click();
        await answered();
      });
    };
    for (const name of ["Arjun Mehta", "Vikram Rao"]) await press(name);
    await act(async () => {
      for (const answer of answers)
        answer(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
      await answered();
    });
    expect(said()).toEqual(
      ["Arjun Mehta", "Vikram Rao"].map((who) => copy.remedy.refused(who, copy.remedy.errors.unknown)),
    );
    decided = () => Response.json({ ok: true });
    await press("Vikram Rao");
    expect(said()).toEqual([]);
  });

  it("shows the client beside the chat, with the ways into their page", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    const panel = document.body.querySelector(`[aria-label="${copy.panel.title}"]`);
    expect(panel?.textContent).toContain(copy.panel.visit("Thu 24 Sep, 12:00 pm", "Service visit"));
    expect(panel?.textContent).toContain("Gurgaon");
    expect(panel?.querySelector(`a[href$="/payments"]`)?.textContent).toBe(copy.panel.links.payments);
  });

  it("sends a matter from the chat to the client’s city", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    const press = async (label: string) => {
      await act(async () => {
        [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === label)?.click();
        await answered();
      });
    };
    await press(copy.cityMatter.open);
    const box = [...document.body.querySelectorAll("textarea")].find((each) => each.maxLength === 300);
    act(() => {
      if (box !== undefined) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "Needs a re-fit.");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    // The chat's own Send is beside it; the matter's is in the drawer the client's column opens.
    await act(async () => {
      [...document.body.querySelectorAll("dialog button")]
        .find((each) => each.textContent.trim() === copy.cityMatter.send)
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await answered();
    });
    expect(posted.at(-1)).toEqual({
      path: `/api/conversations/${ARJUN.id}/city-matter`,
      body: { note: "Needs a re-fit." },
    });
    expect(document.body.textContent).toContain(copy.cityMatter.sent("Gurgaon"));
  });

  it("lists the Care team with their days off and leave", async () => {
    await showSettings();
    const team = document.body.querySelector('[aria-labelledby="care-team"]') ?? page;
    expect(team.textContent).toContain("ravi@maneman.test");
    expect(team.textContent).toContain(copy.team.weekdays[0]);
    expect(team.textContent).toContain(copy.team.period(LEAVE.from, LEAVE.to));
    expect(team.textContent).toContain(copy.team.offShift + copy.team.coveredBy("ravi@maneman.test"));
    expect(team.textContent).toContain(copy.team.you.on("9:00 am"));
    // How many of each member's devices ring for a message waiting on us.
    const last = [...team.querySelectorAll("tbody tr")].map((row) => row.lastElementChild?.textContent);
    expect(last).toEqual([copy.team.alerts.devices(2), copy.team.alerts.off]);
  });

  /** A member's record, opened from their row beside the table. */
  const openMember = async (email: string) => {
    await act(async () => {
      page.querySelector<HTMLButtonElement>(`button[aria-label="${copy.team.open(email)}"]`)?.click();
      await answered();
    });
  };

  it("moves every client of one member to another", async () => {
    await showSettings();
    await openMember("ravi@maneman.test");
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>(`button[aria-label="${copy.team.moveAllLabel("ravi@maneman.test")}"]`)
        ?.click();
      await answered();
    });
    await act(async () => {
      [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === copy.team.move)?.click();
      await answered();
    });
    expect(posted.at(-1)).toEqual({
      path: "/api/care-team/move-all",
      body: { from: "ravi@maneman.test", to: "asha@maneman.test" },
    });
  });

  it("takes the signed-in member off shift", async () => {
    await showSettings();
    await act(async () => {
      [...document.body.querySelectorAll("button")]
        .find((each) => each.textContent.trim() === copy.team.goOff)
        ?.click();
      await answered();
    });
    expect(posted.at(-1)).toEqual({ path: "/api/care-team/shift", body: { on: false } });
  });

  it("sets the name clients know a member by, where it reads", async () => {
    await showSettings();
    await openMember("ravi@maneman.test");
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>(`button[aria-label="${EDITING.change} ${copy.team.columns.name}"]`)
        ?.click();
      await answered();
    });
    const box = document.body.querySelector<HTMLInputElement>('input[maxlength="40"]');
    act(() => {
      if (box !== null) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "Ravi");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await act(async () => {
      [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === EDITING.save)?.click();
      await answered();
    });
    expect(posted.at(-1)).toEqual({ path: "/api/care-team/name", body: { email: "ravi@maneman.test", name: "Ravi" } });
    expect(document.body.textContent).toContain("Asha");
  });

  it("sets a member’s days off, adds leave and takes it back", async () => {
    await showSettings();
    const click = async (element: Element | null | undefined) => {
      await act(async () => {
        (element as HTMLElement | null | undefined)?.click();
        await answered();
      });
    };
    const button = (label: string) => document.body.querySelector(`button[aria-label="${label}"]`);
    const named = (text: string) =>
      [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === text);
    await openMember("ravi@maneman.test");
    await click(button(`${EDITING.change} ${copy.team.columns.daysOff}`));
    // Monday, in the member's record: the lists behind it have boxes and days of their own.
    await click(document.body.querySelectorAll('dialog[open] input[type="checkbox"]')[1]);
    await click(named(EDITING.save));
    expect(posted.at(-1)).toEqual({
      path: "/api/care-team/days-off",
      body: { email: "ravi@maneman.test", weekdays: [0, 1] },
    });
    await openMember("asha@maneman.test");
    await click(button(copy.team.addLeaveLabel("asha@maneman.test")));
    await chooseDays("Dates", { from: "2026-11-02", to: "2026-11-03" });
    await click(named(copy.team.add));
    expect(posted.at(-1)).toEqual({
      path: "/api/care-team/leave",
      body: { email: "asha@maneman.test", from: "2026-11-02", to: "2026-11-03", leave_type: "casual" },
    });
    await click(button(copy.team.takeBackLabel(copy.team.period(LEAVE.from, LEAVE.to))));
    expect(asked).toContain(`/api/care-team/leave/${LEAVE.id}/delete`);
  });

  it("replies from our number, adds a note, and closes the chat with what it was about", async () => {
    await show();
    await act(async () => {
      chatButton("Arjun Mehta")?.click();
      await answered();
    });
    const box = document.body.querySelector("textarea");
    act(() => {
      if (box !== null) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "Yes, 6:00 pm works.");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    const press = async (label: string) => {
      await act(async () => {
        [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === label)?.click();
        await answered();
      });
    };
    await press(copy.compose.send);
    expect(posted).toEqual([{ path: `/api/conversations/${ARJUN.id}/replies`, body: { text: "Yes, 6:00 pm works." } }]);
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe(copy.compose.sent);
    // Close chat, in the chat's head, opens a drawer asking what it was about, on its open report's, with its own
    // Close chat.
    await press(copy.compose.closeChat);
    await act(async () => {
      [...document.body.querySelectorAll("dialog button")]
        .find((each) => each.textContent.trim() === copy.compose.closeChat)
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await answered();
    });
    expect(posted.at(-1)).toEqual({ path: `/api/conversations/${ARJUN.id}/close`, body: { reason: "billing" } });
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe(copy.compose.closed);
  });
});
