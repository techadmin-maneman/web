// Done on Tasks (apps/ops/src/tasks/DoneTasks.tsx): the tasks that left the board over the last seven days, how each
// left and who cleared it, narrowed by days, kind, how and who, a row opening the same read only.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { states, tables } from "@maneman/ui/words";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, indiaDate, shortDate, todayInIndia } from "@maneman/web-kit/dates";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import type { components } from "../../apps/ops/src/api-schema.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { NO_NAME_OR_NUMBER } from "../../apps/ops/src/content/common.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { DoneTasks } from "../../apps/ops/src/tasks/DoneTasks.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { chooseDays } from "./pickers.ts";

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-12T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

type DoneTask = components["schemas"]["DoneTask"];

const copy = tasks.done;
const ME = "ops@localhost";
const ASHA = "asha.verma@maneman.in";
const AT = "2026-12-18T09:10:00.000Z";

const WHO = {
  signed_in_as: ME,
  sign_out: null,
  staff: { enforced: false, listed: false, roles: [], may_call: [] },
  cities: ["Gurgaon", "Delhi"],
  every_city: true,
};

const left = (id: string, change: Partial<DoneTask>): DoneTask => ({
  id,
  group: "lead_to_contact",
  person: { id: `p-${id}`, name: "Priya Sharma" },
  erased: false,
  detail: null,
  how: "call_logged",
  reason: null,
  by: { kind: "staff", email: ME },
  opened_at: "2026-12-17T04:30:00.000Z",
  closed_at: AT,
  due: "2026-12-17T05:30:00.000Z",
  ...change,
});

/** One of each way a task leaves, and who clears it. */
const EACH: DoneTask[] = [
  left("1", { facts: { group: "lead_to_contact", mobile: "+919810000001" } }),
  left("2", {
    group: "lead_chat",
    person: { id: "p-2", name: "Kabir Suri" },
    how: "chat_replied",
    by: { kind: "staff", email: ASHA },
  }),
  left("3", {
    group: "payment_owed",
    person: { id: "p-3", name: "Rohan Bhalla" },
    how: "payment_recorded",
    by: { kind: "client" },
  }),
  left("4", {
    group: "visit_left_open",
    person: { id: "p-4", name: "Neha Kapoor" },
    how: "visit_done",
    by: { kind: "technician", name: "Imran Khan" },
  }),
  left("5", {
    group: "patch_ending",
    person: { id: "p-5", name: "Arjun Mehta" },
    how: "lapsed",
    by: { kind: "system" },
  }),
  left("6", {
    group: "lead_follow_up",
    person: { id: "p-6", name: "Meera Iyer" },
    how: "closed",
    reason: "Wrong number",
  }),
  left("7", {
    group: "recall_call",
    person: { id: "p-7", name: "Dev Malhotra" },
    how: null,
    by: null,
    due: null,
  }),
  left("8", { group: "lead_chat", person: null, erased: true, how: "erased", by: { kind: "system" } }),
  // A span from before spans kept their client, and the look's exit for one: the API names nobody.
  left("9", { group: "address_to_confirm", person: null, how: null, by: null, due: null }),
  left("10", { group: "at_risk_client", person: null, how: "other", by: { kind: "system" }, due: null }),
];

/** One a client cleared who gave no name, one a technician cleared whose record is gone, and one with no number left. */
const UNNAMED: DoneTask[] = [
  left("12", {
    person: { id: "p-12", name: "", mobile: "+919810000012" },
    how: "visit_booked",
    by: { kind: "client" },
  }),
  left("13", { group: "visit_left_open", how: "visit_done", by: { kind: "technician", name: "" } }),
  left("14", {
    group: "recall_call",
    person: { id: "p-14", name: "", mobile: "released:p-14" },
    by: { kind: "client" },
  }),
];

/** A task written by hand about nobody: what it asks for is its second line, never its name. */
const WRITTEN = left("30", {
  group: "staff_task_operations",
  person: null,
  facts: { group: "staff_task_operations" },
  detail: "Count the Gurgaon stockroom",
  how: "done",
});

/** The same about a client. */
const WRITTEN_FOR_CLIENT: DoneTask = {
  ...WRITTEN,
  id: "31",
  person: { id: "p-31", name: "Kabir Suri" },
  detail: "Bring the walnut swatches",
};

/**
 * Tasks about nobody of ours, as the night's look finds them: a dispute ruled on, with nothing kept of what it turned
 * on, then those lapsed, each named by what it did, the last a visit whose client was erased.
 */
const NOBODY: DoneTask[] = [
  left("29", { group: "no_show_dispute", person: null, by: { kind: "system" } }),
  left("28", { group: "call_not_known", person: null, facts: { group: "call_not_known", to_us: true }, how: "closed" }),
  ...(
    [
      { group: "no_show_dispute", kept: 500 },
      { group: "unanswered_chat", mobile: "+919810000021", instagram: null },
      { group: "lead_chat", mobile: "instagram:178400000000021", instagram: "kabir.styles" },
      {
        group: "leave_request",
        technician: "Imran Khan",
        from: "2026-10-12",
        to: "2026-10-13",
        note: null,
        leave_type: null,
      },
      { group: "leave_conflict", technician: "Imran Khan", starts_at: "2026-12-29T05:30:00.000Z" },
      { group: "no_show_decision", technician: "Imran Khan" },
    ] as const
  ).map((facts, n) =>
    left(`2${String(n)}`, { group: facts.group, person: null, facts, how: "lapsed", by: { kind: "system" } }),
  ),
];

/** One closed by hand, for a login that may not see its client: the API gives neither the client nor the reason. */
const HIDDEN = left("32", {
  group: "made_to_order_ask",
  person: null,
  facts: { group: "made_to_order_ask", kind: "replacement", name: "Mane Man Natural" },
  how: "closed",
});

/** What the days hold, whatever a narrowing finds. */
const GROUPS = [...new Set(EACH.map((done) => done.group))];

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** An at-risk client's task that left three weeks ago, nine weeks after their last visit. */
const LEFT_AT_RISK = (): DoneTask => {
  const closed = apiNow() - 3 * WEEK;
  return left("11", {
    group: "at_risk_client",
    how: "other",
    by: { kind: "system" },
    opened_at: new Date(closed - WEEK).toISOString(),
    closed_at: new Date(closed).toISOString(),
    facts: { group: "at_risk_client", last_visit_at: new Date(closed - 9 * WEEK).toISOString(), due_on: "2026-11-20" },
  });
};

let page: HTMLDivElement;
let root: Root;
let reads: string[];
let answer:
  | "each"
  | "none"
  | "refused"
  | "forbidden"
  | "cut"
  | "risk"
  | "unnamed"
  | "nobody"
  | "written"
  | "written-client"
  | "hidden";
let phone: boolean;

const settle = (ms = 10) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

/** What Done asked the API: "from=…&group=…", in the order of its letters. */
const asked = (at = -1) => [...new URLSearchParams(reads.at(at))].map((pair) => pair.join("=")).sort();

function answered(url: string): Promise<Response> {
  const address = new URL(url, "https://ops.maneman.test");
  if (address.pathname === "/api/whoami") return Promise.resolve(Response.json(WHO));
  if (address.pathname === "/api/tasks/done") {
    reads.push(address.search);
    if (answer === "refused") {
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    }
    if (answer === "forbidden") {
      return Promise.resolve(Response.json({ error: { code: "not_permitted", request_id: "r-2" } }, { status: 403 }));
    }
    // Nothing matches a narrowing by what, how or who; the days alone find each.
    const narrowed = ["group", "how", "by"].some((name) => address.searchParams.has(name));
    const lists = {
      risk: [LEFT_AT_RISK()],
      unnamed: UNNAMED,
      nobody: NOBODY,
      written: [WRITTEN],
      "written-client": [WRITTEN_FOR_CLIENT],
      hidden: [HIDDEN],
      none: [],
    };
    const shown = narrowed ? [] : answer in lists ? lists[answer as keyof typeof lists] : EACH;
    return Promise.resolve(Response.json({ tasks: shown, truncated: answer === "cut", groups: GROUPS, staff: [ASHA] }));
  }
  return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
}

const select = (name: string): HTMLSelectElement => {
  const each = [...page.querySelectorAll("select")].find(
    (one) => (one.getAttribute("aria-label") ?? one.labels[0]?.textContent.trim()) === name,
  );
  if (each === undefined) throw new Error(`no list named ${name}`);
  return each;
};

async function choose(name: string, value: string) {
  act(() => {
    const box = select(name);
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}

const button = (name: string, within: ParentNode = page) =>
  [...within.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent.trim()) === name,
  );

async function press(target: HTMLElement | undefined) {
  if (target === undefined) throw new Error("nothing to press");
  act(() => {
    target.click();
  });
  await settle();
}

async function openDone() {
  await act(async () => {
    root.render(createElement(DoneTasks));
    await Promise.resolve();
  });
  await settle();
}

/** Each row of the table: its cells' words. */
const rows = () =>
  [...page.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("th, td")].map((cell) => cell.textContent.trim()),
  );

const lastWeek = () => {
  const today = todayInIndia(apiNow());
  return [`from=${addDays(today, -6)}`, `to=${today}`];
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  [reads, answer, phone] = [[], "each", false];
  window.history.replaceState(null, "", "/tasks?tab=done");
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === MEDIA.phone && phone,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal("fetch", contractChecked("ops", answered));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

describe("Done on Tasks", () => {
  it("opens on the last seven days, one read", async () => {
    await openDone();
    expect(reads).toHaveLength(1);
    expect(asked()).toEqual(lastWeek());
  });

  it("says how each left and who cleared it: you, staff whole, the client, a technician, the system or a dash", async () => {
    await openDone();
    const [what, who, how, by] = [0, 1, 2, 3].map((cell) => rows().map((row) => row[cell]));
    expect(who).toEqual([
      "Priya Sharma",
      "Kabir Suri",
      "Rohan Bhalla",
      "Neha Kapoor",
      "Arjun Mehta",
      "Meera Iyer",
      "Dev Malhotra",
      tasks.disputeErased,
      `—${states.none}`,
      `—${states.none}`,
    ]);
    // Who cleared it is beneath how too, for a table with no room for its column; none where it was not kept.
    const beneath = (by ?? []).map((words) => (words?.startsWith("—") === true ? "" : words));
    const left = [
      copy.hows.call_logged,
      copy.hows.chat_replied,
      copy.hows.payment_recorded,
      copy.hows.visit_done,
      copy.hows.lapsed,
      copy.closed("Wrong number"),
      `—${states.none}`,
      copy.hows.erased,
      `—${states.none}`,
      copy.hows.other,
    ];
    expect(how).toEqual(left.map((words, at) => `${words}${beneath[at] ?? ""}`));
    expect(by).toEqual([
      "You",
      "Asha Verma",
      "Rohan Bhalla",
      "Imran Khan",
      "System",
      "You",
      `—${states.none}`,
      "System",
      `—${states.none}`,
      "System",
    ]);
    // The line beneath what it was, as the board gave it as it left; none where nothing kept what it turned on.
    expect(what?.[0]).toMatch(new RegExp(`^${tasks.groups.lead_to_contact}Left their details`));
    expect(what?.[1]).toBe(tasks.groups.lead_chat);
  });

  it("says a task was closed by hand, and no more, to a login that may not see its client", async () => {
    answer = "hidden";
    await openDone();
    expect(rows()[0]?.slice(1)).toEqual(["Mane Man Natural", `${copy.hows.closed}You`, "You", expect.any(String)]);
  });

  it("words the line beneath as at the task's exit, not as today", async () => {
    answer = "risk";
    await openDone();
    expect(rows()[0]?.[0]).toBe(`${tasks.groups.at_risk_client}${tasks.subs.at_risk_client(9, "Fri 20 Nov")}`);
  });

  it("opens a row read only, with when it opened and left, how and by", async () => {
    await openDone();
    await press(button(tasks.groups.lead_chat));
    const drawer = document.querySelector("dialog[open]");
    expect(drawer?.textContent).toContain("Kabir Suri");
    expect(drawer?.textContent).toContain(copy.opened);
    expect(drawer?.textContent).toContain(copy.left);
    expect(drawer?.textContent).toContain(copy.hows.chat_replied);
    expect(drawer?.textContent).toContain("Asha Verma");
    // Nothing to do in it: its one button closes it.
    expect([...(drawer?.querySelectorAll("button") ?? [])]).toHaveLength(1);
  });

  it("calls a client with no name by their number, and a technician whose record is gone by the dash", async () => {
    answer = "unnamed";
    await openDone();
    const number = phoneWords("+919810000012");
    expect(rows().map((row) => [row[1], row[3]])).toEqual([
      [number, number],
      ["Priya Sharma", `—${states.none}`],
      [NO_NAME_OR_NUMBER, NO_NAME_OR_NUMBER],
    ]);
    await press(button(tasks.groups.lead_to_contact));
    expect(document.querySelector("dialog[open] h2")?.textContent).toBe(number);
  });

  it("names a task about nobody as the board does: a chat's number or account, a technician's leave by theirs", async () => {
    answer = "nobody";
    await openDone();
    const visit = tasks.visit(shortDate(indiaDate(NOBODY.at(-1)?.opened_at ?? "")));
    const chats = [phoneWords("+919810000021"), "kabir.styles"];
    const names = [
      tasks.disputeErased,
      tasks.write.noClient,
      tasks.disputeErased,
      ...chats,
      "Imran Khan",
      tasks.visit("Tue 29 Dec"),
      visit,
    ];
    expect(rows().map((row) => row[1])).toEqual(names);
    await press([...page.querySelectorAll<HTMLElement>("tbody th button")].at(-1));
    expect(document.querySelector("dialog[open] h2")?.textContent).toBe(visit);
  });

  it("calls a task written by hand about nobody No client, as the board does, and says what it asked for once", async () => {
    answer = "written";
    await openDone();
    expect(rows().map((row) => row[1])).toEqual([tasks.write.noClient]);
    await press(page.querySelector<HTMLElement>("tbody th button") ?? undefined);
    const drawer = document.querySelector("dialog[open]");
    expect(drawer?.querySelector("h2")?.textContent).toBe(tasks.write.noClient);
    expect(drawer?.textContent.split("Count the Gurgaon stockroom")).toHaveLength(2);
  });

  it("says what a task written by hand asked for, beside its client too: beneath it, and on a phone's line", async () => {
    answer = "written-client";
    await openDone();
    expect(rows()[0]?.[0]).toContain("Bring the walnut swatches");
    expect(rows()[0]?.[1]).toBe("Kabir Suri");
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    phone = true;
    await openDone();
    expect(page.textContent).toMatch(/Kabir Suri\s·\sBring the walnut swatches\s·\s/);
  });

  it("keeps every kind and member of staff to choose from while a choice is refused", async () => {
    await openDone();
    answer = "refused";
    await choose(copy.how, "chat_replied");
    expect(page.querySelector("tbody")).toBeNull();
    expect([...select(tasks.columns.what).options].map((option) => option.value)).toEqual(["", ...GROUPS]);
    expect([...select(copy.by).options].map((option) => option.value)).toContain(ASHA);
  });

  it("titles the drawer of one about nobody kept by what it was, Who a dash", async () => {
    await openDone();
    await press(button(tasks.groups.address_to_confirm));
    const drawer = document.querySelector("dialog[open]");
    expect(drawer?.querySelector("h2")?.textContent).toBe(tasks.groups.address_to_confirm);
    expect(drawer?.textContent).toContain(`${tasks.columns.who}—${states.none}`);
  });

  it("sends each choice as it is made, and Clear goes back to the last seven days", async () => {
    await openDone();
    await choose(tasks.columns.what, "lead_chat");
    expect(asked()).toEqual([...lastWeek(), "group=lead_chat"].sort());
    // Nothing it finds, and still every kind of those days to go to next.
    expect([...select(tasks.columns.what).options].map((option) => option.value)).toEqual(["", ...GROUPS]);
    await choose(copy.how, "chat_replied");
    expect(asked()).toEqual([...lastWeek(), "group=lead_chat", "how=chat_replied"].sort());
    expect([...select(copy.by).options].map((option) => option.textContent)).toEqual([
      copy.everyone,
      "System",
      "Asha Verma",
    ]);
    await choose(copy.by, ASHA);
    expect(asked()).toContain(`by=${ASHA}`);
    await chooseDays(tables.period, { from: "2026-12-01", to: "2026-12-13" }, page);
    await settle();
    expect(asked()).toEqual(
      ["from=2026-12-01", "to=2026-12-13", "group=lead_chat", "how=chat_replied", `by=${ASHA}`].sort(),
    );
    await press(button(tables.clear));
    expect(asked()).toEqual(lastWeek());
  });

  it("says when nothing left in those days, and offers another go when the read is refused", async () => {
    answer = "none";
    await openDone();
    expect(page.textContent).toContain(copy.none);
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    answer = "refused";
    await openDone();
    expect(page.querySelector("tbody")).toBeNull();
    expect(page.textContent).not.toContain(copy.none);
    answer = "each";
    await press(button(states.retry));
    expect(rows()).toHaveLength(EACH.length);
  });

  it("says nothing matches what was chosen, with Clear to go back, and nothing left where only the days are", async () => {
    await openDone();
    await choose(copy.how, "wrote_back");
    expect(page.querySelector("tbody")).toBeNull();
    expect(page.textContent).toContain(copy.noMatch);
    expect(page.textContent).not.toContain(copy.none);
    await press(button(tables.clear));
    expect(rows()).toHaveLength(EACH.length);

    answer = "none";
    await chooseDays(tables.period, { from: "2026-12-01", to: "2026-12-13" }, page);
    await settle();
    expect(page.textContent).toContain(copy.none);
    expect(page.textContent).not.toContain(copy.noMatch);
  });

  it("shows the refusal of a login with no View on Tasks as a read that failed, listing nothing", async () => {
    answer = "forbidden";
    await openDone();
    expect(page.querySelector("tbody")).toBeNull();
    expect(page.textContent).toContain(states.failed);
    expect(page.textContent).not.toContain(copy.none);
  });

  it("says the latest are shown, and to choose fewer days, where more left than are listed", async () => {
    await openDone();
    expect(page.textContent).not.toContain(copy.more(EACH.length));
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    answer = "cut";
    await openDone();
    expect(page.textContent).toContain(copy.more(EACH.length));
    expect(page.textContent).not.toContain(tasks.truncated);
  });

  it("lists them on a phone: whom it was about and how", async () => {
    phone = true;
    await openDone();
    expect(page.querySelector("table")).toBeNull();
    expect(page.textContent).toMatch(new RegExp(`Kabir Suri\\s·\\s${copy.hows.chat_replied}`));
    // The table's dash where how was not kept, on the phone too.
    expect(page.textContent).toMatch(new RegExp(`Dev Malhotra\\s·\\s—${states.none}`));
    // Whom it was about, where nobody was kept, as a dash too.
    expect(page.textContent).toMatch(
      new RegExp(`${tasks.groups.address_to_confirm}—${states.none}\\s·\\s—${states.none}`),
    );
    expect(page.textContent).toMatch(
      new RegExp(`${tasks.groups.at_risk_client}—${states.none}\\s·\\s${copy.hows.other}`),
    );
  });
});
