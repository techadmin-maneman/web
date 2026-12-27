// Activity in the console (apps/ops/src/activity/ActivityScreen.tsx): the audit log is read once when the page opens
// and once for each choice in its bar, which applies at once, never again on its own. The same lists on a client's
// History tab narrow that client's record, and leave the page's address as it is.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dataChanged } from "@maneman/ui/useLoad";
import { states, tables } from "@maneman/ui/words";
import { ActivityScreen, RecordActivity } from "../../apps/ops/src/activity/ActivityScreen.tsx";
import { shell } from "../../apps/ops/src/content.ts";
import { activity } from "../../apps/ops/src/content/activity.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { chooseDays } from "./pickers.ts";

const copy = activity.filters;
const LEFT = "asha@maneman.in";

let page: HTMLDivElement;
let root: Root;
let reads: string[];
let finds: string[];
/** What a search for a client answers: those found, a refusal, or nothing yet. */
let found: "clients" | "nameless" | "none" | "refused" | "hangs";
/** The log as it stands at each read, two entries a page. */
let log: ReturnType<typeof noteOn>[];

/** A note written on a client's record, whose name is gone once they are erased. */
const noteOn = (id: number, name: string | null) => ({
  id,
  at: "2026-11-24T05:44:00.000Z",
  surface: "ops",
  actor: { kind: "staff", id: LEFT, name: null },
  action: "ops.call",
  subject: { kind: "person", id: `p-${String(id)}`, label: name },
  detail: { method: "POST", route: "/api/clients/:id/notes", path: `/api/clients/p-${String(id)}/notes` },
});

const settle = (ms = 10) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

/** As the bar asks the log: "actor_kind=client&person=p-1", in the order of its letters. */
const asked = (at = -1) => [...new URLSearchParams(reads.at(at))].map((pair) => pair.join("=")).sort();

const control = <Tag extends "input" | "select">(tag: Tag, name: string): HTMLElementTagNameMap[Tag] => {
  const each = [...page.querySelectorAll(tag)].find(
    (one) => (one.getAttribute("aria-label") ?? one.labels?.[0]?.textContent.trim()) === name,
  );
  if (each === undefined) throw new Error(`no ${tag} named ${name}`);
  return each;
};

const button = (name: string) =>
  [...page.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent.trim()) === name,
  );

async function set(tag: "input" | "select", name: string, value: string) {
  act(() => {
    const box = control(tag, name);
    const kind = tag === "select" ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(kind.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event(tag === "select" ? "change" : "input", { bubbles: true }));
  });
  await settle();
}

async function days(chosen: Parameters<typeof chooseDays>[1]) {
  await chooseDays(tables.period, chosen, page);
  await settle();
}

async function press(target: HTMLElement | undefined) {
  act(() => {
    target?.focus();
    target?.click();
  });
  await settle();
}

async function open(element: ReactNode, address = "/activity") {
  window.history.replaceState(null, "", address);
  await act(async () => {
    root.render(element);
    await Promise.resolve();
  });
  await settle();
}

const NEHA = "0d1e2f30-0000-4000-8000-000000000001";
const FOUND = {
  id: NEHA,
  name: "Neha Kapoor",
  mobile: "+919810000001",
  stage: "active",
  next_visit: null,
  under_way: false,
  not_a_client: false,
  in_clients: true,
  second_number: null,
  city: "Gurgaon",
  same_address: false,
};
/** One who has only written to us, and given no name. */
const NAMELESS = { ...FOUND, name: "" };
const CLIENTS = { clients: [FOUND], nameless: [NAMELESS], none: [] };

function answered(url: string, init: RequestInit): Promise<Response> {
  const address = new URL(url, "https://ops.maneman.test");
  if (address.pathname === "/api/activity") {
    reads.push(address.search);
    const from = Number(address.searchParams.get("cursor") ?? 0);
    const next_cursor = from + 2 < log.length ? String(from + 2) : null;
    return Promise.resolve(Response.json({ entries: log.slice(from, from + 2), next_cursor }));
  }
  if (address.pathname === "/api/activity/staff") return Promise.resolve(Response.json({ staff: [LEFT] }));
  if (address.pathname === "/api/clients/find" && found !== "refused") {
    finds.push(typeof init.body === "string" ? init.body : "");
    if (found === "hangs") return new Promise(() => undefined);
    return Promise.resolve(Response.json({ clients: CLIENTS[found], more: false }));
  }
  return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // A row's details elsewhere on the page open as a modal dialog.
  openDialogsAsJsdomCan();
  [reads, finds, found, log] = [[], [], "clients", []];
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

describe("the Activity page", () => {
  it("reads the log once when it opens, and once more when a filter comes off", async () => {
    await open(createElement(ActivityScreen), "/activity?person=p-1");
    await settle();
    expect(reads).toEqual(["?person=p-1"]);
    expect(page.textContent).toContain(activity.empty);

    await press(button(copy.remove(`${copy.person} · p-1`)));
    expect(reads).toEqual(["?person=p-1", ""]);
    expect(window.location.search).toBe("");
  });

  it("lets the names of clients erased since go from the older entries open beneath", async () => {
    log = [noteOn(4, "Neha Kapoor"), noteOn(3, "Kabir Suri"), noteOn(2, "Rohan Bhalla")];
    await open(createElement(ActivityScreen));
    await press(button(activity.older));
    expect(page.textContent).toContain("Rohan Bhalla");
    // A newer entry moves Kabir's off the latest page as both are erased.
    log = [noteOn(5, "Arjun Mehta"), noteOn(4, "Neha Kapoor"), noteOn(3, null), noteOn(2, null)];
    act(dataChanged);
    await settle(300);
    expect(page.textContent).toContain("Arjun Mehta");
    expect(page.textContent).not.toMatch(/Kabir Suri|Rohan Bhalla/);
    expect(reads.slice(-2)).toEqual(["", "?cursor=2"]);
  });

  it("applies each choice as it is made, one read each, into the address", async () => {
    await open(createElement(ActivityScreen));
    await set("select", copy.area, "discount_codes");
    expect(asked()).toEqual(["area=discount_codes"]);
    await set("select", copy.action, "deleted");
    expect(asked()).toEqual(["area=discount_codes", "kind=deleted"]);
    // A finger's choice may leave nothing focused: the keyboard is not sent to the first list for it.
    expect(document.activeElement).toBe(document.body);
    await days({ from: "2026-12-01", to: "2026-12-13" });
    expect(asked()).toEqual(["area=discount_codes", "from=2026-12-01", "kind=deleted", "to=2026-12-13"]);
    expect(reads).toHaveLength(5);
    expect(window.location.search).toBe(reads.at(-1));
    // A day cleared in the picker comes off on its own.
    await days({ from: "" });
    expect(asked()).toEqual(["area=discount_codes", "kind=deleted", "to=2026-12-13"]);
  });

  it("offers everyone, each kind of person, then each member of staff in the log by name", async () => {
    await open(createElement(ActivityScreen));
    const who = control("select", copy.who);
    expect([...who.options].map((option) => option.textContent)).toEqual([
      copy.everyone,
      ...Object.values(copy.kinds),
      "Asha",
    ]);
    await set("select", copy.who, LEFT);
    expect(asked()).toEqual([`actor=${LEFT}`, "actor_kind=staff"]);
    // From one person to a kind of person, the person goes.
    await set("select", copy.who, "automatic");
    expect(asked()).toEqual(["actor_kind=automatic"]);
    await set("select", copy.who, "");
    expect(asked()).toEqual([]);
  });

  it("reads an earlier build's link to what a job or a token did as System", async () => {
    await open(createElement(ActivityScreen), "/activity?actor_kind=service");
    expect(asked()).toEqual(["actor_kind=automatic"]);
    expect(control("select", copy.who).value).toBe("automatic");
  });

  it("clears every filter at once, the pages opened kept shown, and sends the keyboard to the bar's first box", async () => {
    await open(createElement(ActivityScreen), "/activity?person=p-1&area=money");
    await press(control("input", copy.reads));
    expect(asked()).toEqual(["area=money", "person=p-1", "reads=include"]);
    await press(button(tables.clear));
    expect(asked()).toEqual(["reads=include"]);
    expect(document.activeElement).toBe(page.querySelector('[role="combobox"]'));
    expect(button(tables.clear)).toBeUndefined();
  });

  it("narrows to a client picked by name, whose name never reaches the address", async () => {
    await open(createElement(ActivityScreen));
    await set("input", copy.findClient, "neha");
    await settle(300);
    expect(finds).toEqual(['{"text":"neha"}']);
    await press([...page.querySelectorAll<HTMLElement>('[role="option"]')].at(0));
    expect(asked()).toEqual([`person=${NEHA}`]);
    expect(window.location.href).not.toContain("Neha");
    expect(button(copy.remove("Neha Kapoor"))).toBeDefined();
    // A search changes nothing, so the log is read for the client picked alone.
    await settle(300);
    expect(reads).toHaveLength(2);
    expect(control("input", copy.findClient).value).toBe("");
  });

  it("calls a client picked by their number where they have given no name", async () => {
    await open(createElement(ActivityScreen));
    found = "nameless";
    await set("input", copy.findClient, "98100");
    await settle(300);
    const options = [...page.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((each) => each.textContent)).toEqual(["+91 98100 00001"]);
    await press(options.at(0));
    expect(window.location.href).not.toContain("98100");
    expect(button(copy.remove("+91 98100 00001"))).toBeDefined();
  });

  it("tells a search still out from one that found nobody, and from one that failed", async () => {
    await open(createElement(ActivityScreen));
    found = "hangs";
    await set("input", copy.findClient, "neha");
    await settle(300);
    expect(page.querySelector('[role="status"]')?.textContent).toBe(states.loading);
    expect(page.textContent).not.toContain(shell.palette.none);
    found = "none";
    await set("input", copy.findClient, "nehal");
    await settle(300);
    expect(page.textContent).toContain(shell.palette.none);
    found = "refused";
    await set("input", copy.findClient, "nehali");
    await settle(300);
    expect(page.textContent).toContain(states.failed);
    expect(page.textContent).not.toContain(shell.palette.none);
  });
});

describe("a client's own activity, on their History tab", () => {
  const CLIENTS_PAGE = "/clients/p-1/history";

  it("narrows their record by who, area, action and days, and leaves the address alone", async () => {
    await open(createElement(RecordActivity, { person: "p-1" }), CLIENTS_PAGE);
    expect(reads).toEqual(["?person=p-1"]);
    expect(page.textContent).toContain(activity.recordEmpty);
    await set("select", copy.who, "technician");
    await set("select", copy.area, "visits");
    await set("select", copy.action, "refused");
    await days({ from: "2026-12-01" });
    expect(asked()).toEqual(["actor_kind=technician", "area=visits", "from=2026-12-01", "kind=refused", "person=p-1"]);
    expect(reads).toHaveLength(5);
    expect(page.textContent).toContain(activity.empty);
    expect(window.location.pathname + window.location.search).toBe(CLIENTS_PAGE);
  });

  it("goes back to their whole record on Clear, and offers no client to search for", async () => {
    await open(createElement(RecordActivity, { person: "p-1" }), CLIENTS_PAGE);
    await set("select", copy.area, "money");
    await press(button(tables.clear));
    expect(asked()).toEqual(["person=p-1"]);
    expect(page.textContent).toContain(activity.recordEmpty);
    expect(page.querySelector('[role="combobox"]')).toBeNull();
  });
});
