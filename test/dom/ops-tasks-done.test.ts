// Done on Tasks (apps/ops/src/tasks/DoneTasks.tsx): the tasks that left the board over the last seven days, how each
// left and who cleared it, narrowed by days, kind, how and who, a row opening the same read only.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { states, tables } from "@maneman/ui/words";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, todayInIndia } from "@maneman/web-kit/dates";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import type { components } from "../../apps/ops/src/api-schema.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { DoneTasks } from "../../apps/ops/src/tasks/DoneTasks.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { chooseDays } from "./pickers.ts";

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
    group: "upi_due",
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
  left("7", { group: "recall_call", person: { id: "p-7", name: "Dev Malhotra" }, how: null, by: null, due: null }),
  left("8", { group: "lead_chat", person: null, erased: true, how: "erased", by: { kind: "system" } }),
];

let page: HTMLDivElement;
let root: Root;
let reads: string[];
let answer: "each" | "none" | "refused";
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
    const shown = answer === "each" ? EACH : [];
    return Promise.resolve(Response.json({ tasks: shown, truncated: false, staff: [ASHA] }));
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
      copy.erased,
    ]);
    expect(how).toEqual([
      copy.hows.call_logged,
      copy.hows.chat_replied,
      copy.hows.payment_recorded,
      copy.hows.visit_done,
      copy.hows.lapsed,
      copy.closed("Wrong number"),
      `—${states.none}`,
      copy.hows.erased,
    ]);
    expect(by).toEqual([
      "You",
      "Asha Verma",
      "Rohan Bhalla",
      "Imran Khan",
      "System",
      "You",
      `—${states.none}`,
      "System",
    ]);
    // The line beneath what it was, as the board gave it as it left; none where nothing kept what it turned on.
    expect(what?.[0]).toMatch(new RegExp(`^${tasks.groups.lead_to_contact}Left their details`));
    expect(what?.[1]).toBe(tasks.groups.lead_chat);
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

  it("sends each choice as it is made, and Clear goes back to the last seven days", async () => {
    await openDone();
    await choose(tasks.columns.what, "lead_chat");
    expect(asked()).toEqual([...lastWeek(), "group=lead_chat"].sort());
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

  it("lists them on a phone: whom it was about and how", async () => {
    phone = true;
    await openDone();
    expect(page.querySelector("table")).toBeNull();
    expect(page.textContent).toMatch(new RegExp(`Kabir Suri\\s·\\s${copy.hows.chat_replied}`));
    // The table's dash where how was not kept, on the phone too.
    expect(page.textContent).toMatch(new RegExp(`Dev Malhotra\\s·\\s—${states.none}`));
  });
});
