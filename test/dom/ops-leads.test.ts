// Leads (apps/ops/src/leads/; docs/decisions/0413-leads-for-growth.md): what an address narrows the list to, how a
// lead's days read, a contact logged from the list with what it sends, and the Follow-up tab on their page. Every name
// and number is made up.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientQueryOf, keepClientQuery } from "../../apps/ops/src/clients/clients-asked.ts";
import { currentPatch } from "../../apps/ops/src/content/current-patch.ts";
import { leads as copy } from "../../apps/ops/src/content/leads.ts";
import { lastTold, nextTold, whyNext } from "../../apps/ops/src/leads/lead-words.ts";
import { lastWords, stepWords } from "../../apps/ops/src/lib/lead-standing.ts";
import { keepLeadQuery, leadQueryOf } from "../../apps/ops/src/leads/leads-asked.ts";
import { LeadFollowUp } from "../../apps/ops/src/leads/LeadFollowUp.tsx";
import { LeadsScreen } from "../../apps/ops/src/leads/LeadsScreen.tsx";
import { filtersOn } from "../../apps/ops/src/lib/ListNarrowing.tsx";
import { narrowedBy } from "../../apps/ops/src/lib/Pick.tsx";
import {
  ASKED_NOT,
  GAURAV,
  KARAN,
  type Lead,
  leadRecord,
  LEADS_READ_AT,
  leadsFound,
  NEW_LEAD,
  NO_LEADS,
  RAJAT,
  TRIED_AGAIN,
  VIVEK,
} from "../../e2e/ops/fixtures/leads.ts";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

describe("what an address narrows the list to", () => {
  const ASKED =
    "?step=trying&city=Delhi&source=meta_ads&owner=&patch=wears&follow_up=due&joined_from=2026-12-01&cursor=MQ";

  it("is read back as it was kept, its page with it", () => {
    const query = leadQueryOf(ASKED, true);
    expect(query).toEqual({
      ...{ step: "trying", city: "Delhi", source: "meta_ads", owner: "", patch: "wears", follow_up: "due" },
      ...{ joined_from: "2026-12-01", cursor: "MQ" },
    });
    window.history.replaceState(null, "", "/leads");
    keepLeadQuery(query);
    expect(leadQueryOf(location.search, true)).toEqual(query);
    keepLeadQuery({});
    expect(location.search).toBe("");
  });

  it("starts another city's list at its first page, and leaves out what the API would refuse", () => {
    expect(leadQueryOf(ASKED, false)).not.toHaveProperty("cursor");
    expect(leadQueryOf("?step=won&source=tv&patch=maybe&follow_up=soon&joined_to=today&cursor=a%20b", true)).toEqual(
      {},
    );
    // One lost has no follow-up to narrow by.
    expect(leadQueryOf("?step=lost&follow_up=due", true)).toEqual({ step: "lost" });
  });

  it("counts its filters, a period once and the step not at all", () => {
    expect(filtersOn(leadQueryOf(ASKED, true), "step")).toBe(6);
    expect(filtersOn({ step: "lost", joined_from: "2026-12-01", joined_to: "2026-12-10" }, "step")).toBe(1);
    expect(filtersOn({ step: "lost", cursor: "MQ" }, "step")).toBe(0);
    expect(narrowedBy({ step: "lost", city: "Delhi", cursor: "MQ" }, { city: undefined })).toEqual({ step: "lost" });
  });

  it("reads the clients' list the same way", () => {
    const asked =
      "?view=fitted&package=essential&care_person=asha%40maneman.test&last_visit=over_90&joined_to=2026-12-10";
    const query = clientQueryOf(asked);
    expect(filtersOn(query, "view")).toBe(4);
    window.history.replaceState(null, "", "/clients");
    keepClientQuery(query);
    expect(clientQueryOf(location.search)).toEqual(query);
    expect(clientQueryOf("?view=lead&last_visit=never&joined_from=May")).toEqual({});
  });
});

describe("how a lead's days read", () => {
  const TODAY = "2026-12-14";
  const plain = (words: string | null) => words?.replaceAll("\u00a0", " ");

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T06:00:00.000Z`), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is by the hour for today and yesterday, then by the day, with its year where it is another's", () => {
    expect(plain(lastTold("2025-12-12T12:40:00.000Z", TODAY))).toBe("Fri 12 Dec 2025");
    expect(plain(lastTold("2026-12-13T12:40:00.000Z", TODAY))).toBe("Yesterday, 6:10 pm");
    expect(plain(lastTold("2026-12-11T12:40:00.000Z", TODAY))).toBe("Fri 11 Dec");
  });

  it("gives a follow-up its time and a patch's call its day, and says why where nobody set it", () => {
    const next = (over: Partial<NonNullable<Lead["next"]>>) => ({
      ...{ at: "2026-12-15T05:30:00.000Z", why: "follow_up" as const, late: false },
      ...over,
    });
    expect(plain(nextTold(next({}), TODAY))).toBe("Tomorrow, 11:00 am");
    expect(plain(nextTold(next({ why: "patch_ending" }), TODAY))).toBe("Tomorrow");
    const whyOf = (why: NonNullable<Lead["next"]>["why"], was: Lead["was_lost"] = null) =>
      plain(whyNext({ next: next({ why }), was_lost: was }));
    expect(whyNext({ next: null, was_lost: null })).toBeNull();
    expect(whyNext({ next: next({}), was_lost: null })).toBeNull();
    expect(whyOf("reply")).toBe(copy.why.reply);
    // One tried again, with why they were lost.
    expect(whyOf("try_again", TRIED_AGAIN.was_lost)).toBe("Try again · The price");
  });

  it("tells a visit booked by its kind, and the last contact by how and what", () => {
    expect(stepWords(RAJAT)).toBe(copy.booked.consultation);
    expect(stepWords({ ...RAJAT, visit: null })).toBe(copy.steps.booked);
    expect(stepWords({ ...RAJAT, visit: { type: "service" } })).toBe(copy.booked.service);
    expect(stepWords({ ...RAJAT, visit: { type: "replacement" } })).toBe(copy.booked.other);
    const last = { kind: "contact" as const, at: LEADS_READ_AT, way: "whatsapp" as const, outcome: "later" as const };
    expect(lastWords(last)).toBe("WhatsApp, asked for time");
    expect(lastWords({ ...last, kind: "replied", way: null, outcome: null })).toBe(copy.replied);
    expect(lastWords({ ...last, kind: "wrote", way: null, outcome: null })).toBe(copy.wrote);
    expect(lastWords({ ...last, kind: "called", way: null, outcome: null })).toBe("They called");
  });
});

let page: HTMLDivElement;
let root: Root;
let phone: boolean;
/** The leads as the API holds them, and the one whose page is open. */
let held: readonly Lead[];
let open: Lead;
let posted: { path: string; body: unknown }[];
/** The fields the API refuses a contact for; none, and it is kept. */
let refused: readonly string[];

function write(path: string, body: unknown): Response {
  posted.push({ path, body });
  if (refused.length > 0)
    return Response.json({ error: { code: "invalid_request", fields: refused, request_id: "r-1" } }, { status: 400 });
  if (path.endsWith("/lost")) {
    const { lost_reason: reason } = body as { lost_reason: string | null };
    open = reason === null ? { ...KARAN } : { ...GAURAV, id: KARAN.id };
    held = held.filter(({ id }) => id !== GAURAV.id);
    return new Response(null, { status: 204 });
  }
  if (path.endsWith("/owner")) {
    open = { ...open, owner: (body as { email: string }).email };
    return Response.json(open);
  }
  // Reached: their next call is another day's, so the list narrowed to today's no longer has them.
  held = held.filter(({ id }) => !path.includes(id));
  return Response.json(open);
}

function answer(url: string, init?: RequestInit): Response {
  const { pathname: path } = new URL(url, "https://ops.maneman.test");
  const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  if (path === "/api/leads/find") return Response.json(held.length === 0 ? NO_LEADS : leadsFound(held));
  if (init?.method === "POST") return write(path, body);
  if (path === `/api/leads/${KARAN.id}`) return Response.json(leadRecord(open));
  return Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(LEADS_READ_AT);
  held = [KARAN, NEW_LEAD, VIVEK];
  open = KARAN;
  posted = [];
  refused = [];
  phone = false;
  window.history.replaceState(null, "", "/leads");
  openDialogsAsJsdomCan();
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const acted = (what: () => void) =>
  act(async () => {
    what();
    await answered();
  });
/** Until a change in the console has been heard by every part that shows it (packages/ui/useLoad.ts). */
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)));
const show = (what: ReactNode) =>
  acted(() => {
    root.render(createElement("main", { id: "content", tabIndex: -1 }, what));
  });
const shown = () => document.body.textContent.replaceAll("\u00a0", " ");
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
const press = (name: string) => acted(() => button(name)?.click());
/** A box of the open form, by its label's words. */
const box = (label: string) =>
  [...document.querySelectorAll("dialog label")].find((each) => each.textContent.trim() === label) as
    HTMLLabelElement | undefined;
const pick = (label: string) => acted(() => (box(label)?.control ?? box(label)?.querySelector("input"))?.click());
const fill = async (label: string, value: string) => {
  await acted(() => {
    const control = box(label)?.control as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), "value")?.set?.call(control, value);
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  // Left, as a day's box takes what is typed only then.
  await acted(() => box(label)?.control?.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
};
const save = () => button(copy.log.save);

describe("the list", () => {
  it("heads a phone's row with the name or the number, and ends it with when they are contacted next", async () => {
    phone = true;
    held = [KARAN, NEW_LEAD, RAJAT, GAURAV];
    await show(createElement(LeadsScreen));
    const rows = [...page.querySelectorAll("li")].map((row) => row.textContent.replaceAll("\u00a0", " "));
    expect(rows[0]).toContain("Karan BhatiaTrying to reach · Gurgaon");
    expect(rows[0]).toContain("Today, 11:00 am");
    expect(rows[1]).toContain("+91 98100 04102");
    expect(rows[2]).toContain(copy.filters.followUps.none);
    expect(rows[3]).toContain("The price");
    expect(rows[3]).toContain("Sat 12 Dec");
  });

  it("says who asked us not to contact them, open or lost, at a desk and on a phone", async () => {
    const lost = { ...GAURAV, lost: GAURAV.lost === null ? null : { ...GAURAV.lost, try_on: null }, no_contact: true };
    held = [ASKED_NOT, lost];
    phone = true;
    await show(createElement(LeadsScreen));
    const rows = [...page.querySelectorAll("li")].map((row) => row.textContent.replaceAll("\u00a0", " "));
    expect(rows[0]).toContain(copy.neverContact);
    expect(rows[1]).toContain(copy.neverContact);
    phone = false;
    await show(createElement(LeadsScreen, { key: "desk" }));
    expect(shown()).toContain(copy.neverContact);
    window.history.replaceState(null, "", "/leads?step=lost");
    held = [lost];
    await show(createElement(LeadsScreen, { key: "lost" }));
    expect([...page.querySelectorAll("tbody td")].map((cell) => cell.textContent)).toContain(copy.askedNot);
  });

  it("logs a contact, and lands on its heading where the row acted on has gone", async () => {
    await show(createElement(LeadsScreen));
    await press(copy.log.title("Karan Bhatia"));
    // Saved with nothing picked, it sends nothing and goes to what happened.
    await acted(() => save()?.click());
    expect(posted).toEqual([]);
    expect(document.activeElement?.getAttribute("name")).toBe("outcome");
    // What happened is the one thing marked.
    const wrong = [...document.querySelectorAll('dialog [aria-invalid="true"]')];
    expect(wrong.length).toBeGreaterThan(0);
    expect(wrong.every((each) => each.closest("fieldset")?.textContent.startsWith(copy.log.what))).toBe(true);
    await pick(copy.log.outcomes.no_answer);
    expect(shown()).toContain(copy.log.tried(3).replaceAll("\u00a0", " "));
    await pick(copy.lost.open);
    // Given up as they never answered, they are asked for no words of theirs.
    expect((box(copy.lost.reason)?.control as HTMLSelectElement).value).toBe("never_answered");
    expect([box(copy.lost.objection), box(copy.lost.never)]).toEqual([undefined, undefined]);
    expect(box(copy.lost.again)).toBeDefined();
    await acted(() => save()?.click());
    expect(posted).toEqual([
      {
        path: `/api/leads/${KARAN.id}/contacts`,
        body: { way: "call", outcome: "no_answer", lost: { reason: "never_answered" } },
      },
    ]);
    expect(shown()).toContain(copy.log.saved);
    await settled();
    await acted(() => undefined);
    expect(shown()).not.toContain("Karan Bhatia");
    expect(document.activeElement?.textContent).toBe(copy.title);
  });

  it("marks each box the API names, and no other", async () => {
    await show(createElement(LeadsScreen));
    await press(copy.log.title("Karan Bhatia"));
    await pick(copy.log.outcomes.not_interested);
    await fill(copy.lost.reason, "price");
    refused = ["lost.try_on"];
    await acted(() => save()?.click());
    const marked = [...document.querySelectorAll("dialog [aria-invalid]")];
    expect(marked).toEqual([box(copy.lost.again)?.control]);
    expect(shown()).toContain(copy.lost.errors.try_on);
    expect(shown()).not.toContain(copy.lost.errors.reason);
  });

  it("books no call to one who asked us not to contact them, and says so, giving up on them too", async () => {
    held = [{ ...KARAN, no_contact: true }];
    await show(createElement(LeadsScreen));
    await press(copy.log.title("Karan Bhatia"));
    expect(document.querySelector("dialog")?.textContent.replaceAll("\u00a0", " ")).toContain(copy.neverContact);
    await pick(copy.log.outcomes.no_answer);
    expect((box(copy.log.followUp)?.control as HTMLInputElement).value).toBe("");
    expect((box(copy.log.time)?.control as HTMLInputElement).value).toBe("");
    await pick(copy.lost.open);
    // What they asked is ticked, and not ours to take back; nor is there a day to try them again.
    const never = box(copy.lost.never)?.querySelector("input") ?? (box(copy.lost.never)?.control as HTMLInputElement);
    expect([never.checked, never.disabled]).toEqual([true, true]);
    expect((box(copy.lost.again)?.control as HTMLInputElement).disabled).toBe(true);
    await acted(() => save()?.click());
    // Nor is it sent again, as if told to us now.
    expect(posted.at(-1)?.body).toEqual({
      ...{ way: "call", outcome: "no_answer" },
      lost: { reason: "never_answered" },
    });
  });

  it("marks the day or the time left out, not the one given", async () => {
    await show(createElement(LeadsScreen));
    await press(copy.log.title("Karan Bhatia"));
    await pick(copy.log.outcomes.later);
    const marked = () => [...document.querySelectorAll("dialog [aria-invalid]")];
    await fill(copy.log.time, "");
    await acted(() => save()?.click());
    expect(marked()).toEqual([box(copy.log.time)?.control]);
    expect(shown()).toContain(copy.log.errors.time);
    await fill(copy.log.followUp, "");
    await fill(copy.log.time, "18:30");
    await acted(() => save()?.click());
    expect(marked()).toEqual([box(copy.log.followUp)?.control]);
    expect(posted).toEqual([]);
  });

  it("does not save that they wear a patch with nothing of which", async () => {
    await show(createElement(LeadsScreen));
    await press(copy.log.title("+91\u00a098100\u00a004102"));
    await pick(copy.log.outcomes.spoke);
    await pick(copy.log.yes);
    await acted(() => save()?.click());
    expect(posted).toEqual([]);
    expect(shown()).toContain(currentPatch.errors.kind);
    await pick(copy.log.no);
    await fill(copy.log.followUp, "");
    await fill(copy.log.time, "");
    await acted(() => save()?.click());
    expect(posted.at(-1)?.body).toEqual({
      ...{ way: "call", outcome: "spoke" },
      patch: { brand: null, kind: "none", fitted_month: null, last_service_date: null },
    });
  });

  it("says there are none yet", async () => {
    held = [];
    await show(createElement(LeadsScreen));
    expect(shown()).toContain(copy.noneYet);
  });
});

describe("a lead's Follow-up tab", () => {
  const tab = () => createElement(LeadFollowUp, { clientId: KARAN.id });

  it("says where they stand, and takes the keyboard nowhere", async () => {
    await show(tab());
    for (const words of ["Trying to reach", "Today, 11:00 am", "Neha"]) expect(shown()).toContain(words);
    expect(document.activeElement).toBe(document.body);
  });

  it("says one who wrote is to be answered, and what they asked of us", async () => {
    open = { ...ASKED_NOT, id: KARAN.id };
    await show(tab());
    expect(shown()).toContain(`Answer them · ${copy.neverContact}`);
    // Marked lost again, the form opens on what they asked before.
    await press(copy.lost.open);
    expect((box(copy.lost.never)?.querySelector("input") ?? box(copy.lost.never)?.control)?.matches(":checked")).toBe(
      true,
    );
  });

  it("says why one tried again was lost, in our words and theirs", async () => {
    open = { ...TRIED_AGAIN, id: KARAN.id };
    await show(tab());
    expect(shown()).toContain("Try again · The price");
    expect(shown()).toContain(`${copy.columns.words}Waiting for my bonus in March`);
  });

  it("is marked lost and reopened, the keyboard on the button that takes the last one's place", async () => {
    await show(tab());
    await press(copy.lost.open);
    await fill(copy.lost.reason, "price");
    await pick(copy.lost.never);
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>("dialog button")]
        .find((each) => each.type === "submit")
        ?.click();
      await answered();
    });
    expect(posted[0]?.body).toEqual({ lost_reason: "price", no_contact: true });
    await settled();
    await acted(() => undefined);
    expect(shown()).toContain(copy.page.lostOn);
    await acted(() => button(copy.lost.reopenLabel("Gaurav Mehra"))?.click());
    expect(posted.at(-1)?.body).toEqual({ lost_reason: null });
    expect(shown()).toContain(copy.lost.reopened);
    await settled();
    await acted(() => undefined);
    expect(button(copy.log.open)).toBeDefined();
  });
});
