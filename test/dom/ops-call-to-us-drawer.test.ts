// The drawer of a call they made to us (apps/ops/src/clients/CallToUsDrawer.tsx): the task of Care's it names, and when it
// leads there. Everything in it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CallToUsDrawer } from "../../apps/ops/src/clients/CallToUsDrawer.tsx";
import { shortOf, type Of } from "../../apps/ops/src/clients/timeline-words.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { timeline } from "../../apps/ops/src/content/timeline.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

vi.mock("../../apps/ops/src/lib/access.ts", async (actual) => ({
  ...(await actual<typeof import("../../apps/ops/src/lib/access.ts")>()),
  useAccess: () => ({ mayCall: () => false }),
}));

type Call = Of<"call_to_us">;
type LedTo = Call["led_to"][number];
const AT = "2027-09-22T05:10:00.000Z";
const CALL: Call = {
  ...{ kind: "call_to_us", id: "us-1", at: AT, by: { side: "client", name: null }, result: "done", seconds: 40 },
  ...{ text: null, found: [], passed: null, told_problem: false, new_lead: false, led_to: [], visit: null },
};

let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(AT), toFake: ["Date"] });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
});

function show(call: Partial<Call>): string {
  const about = { clientId: "c-1", name: "Rohit", isLead: false, today: "2027-09-22", lines: [] };
  act(() => {
    root.render(createElement(CallToUsDrawer, { call: { ...CALL, ...call }, about, onClose: () => undefined }));
  });
  return document.querySelector("dialog")?.textContent ?? "";
}

const TASKS: LedTo["group"][] = ["told_problem", "asked_for_person", "call_not_known"];
const links = () => [...document.querySelectorAll("dialog a")].map((each) => each.getAttribute("href"));

it.each(TASKS)("names the task a call left, and leads to it while it is open: %s", (group) => {
  const words = timeline.callToUs.task(tasks.groups[group]);
  expect(show({ led_to: [{ group, open: false }] })).toContain(words);
  expect(links()).toEqual([]);
  expect(show({ led_to: [{ group, open: true }] })).toContain(words);
  expect(links()).toEqual([`/tasks?kind=${group}`]);
});

it("names both tasks of a call that left two, and leads to the one still open", () => {
  const led_to: LedTo[] = [
    { group: "told_problem", open: false },
    { group: "asked_for_person", open: true },
  ];
  const words = show({ result: "asked_for_person", told_problem: true, led_to });
  for (const { group } of led_to) expect(words).toContain(timeline.callToUs.task(tasks.groups[group]));
  expect(links()).toEqual(["/tasks?kind=asked_for_person"]);
});

it("names no task of a call that left none", () => {
  expect(show({})).not.toContain(timeline.callToUs.ledTo);
});

const VISIT = { did: "moved", type: "service", starts_at: "2027-09-26T05:30:00.000Z", cancelled: false } as const;

it("leads to the visit the call moved, as it stands, after any task", () => {
  const led_to: LedTo[] = [{ group: "told_problem", open: true }];
  const words = show({ led_to, visit: VISIT }).replaceAll("\u00a0", " ");
  expect(words).toContain("Service visit, Sun 26 Sep, 11:00 am");
  expect(links()).toEqual(["/tasks?kind=told_problem", "/clients/c-1/visits"]);
});

it("says plainly that the demo a call booked is cancelled, as Visits does not list it", () => {
  expect(show({ visit: { ...VISIT, did: "booked", type: "consultation", cancelled: true } })).toContain(
    "Demo cancelled",
  );
  expect(links()).toEqual([]);
});

it("draws a visit booked, and one they were told of that is not, each in its own tone", () => {
  const look = (call: Partial<Call>) => {
    const words = (show(call), timeline.callToUs.cameTo({ ...CALL, ...call }));
    return [...document.querySelectorAll("dialog span")].filter((each) => each.textContent === words).at(-1)?.className;
  };
  const late = look({ visit: VISIT, led_to: [{ group: "told_moved", open: true }] });
  expect(look({ visit: VISIT, result: "asked_for_person" })).toBe(look({}));
  expect(late).not.toBe(look({}));
  expect(late).not.toBe(look({ told_problem: true }));
  expect(late).not.toBe(look({ result: "asked_not_to_be_called" }));
});

it("says first of one who asked us to stop that they did, and as nothing to see to", () => {
  const badge = (call: Partial<Call>) => {
    show(call);
    const words = timeline.callToUs.cameTo({ ...CALL, ...call });
    return [...document.querySelectorAll("dialog span")].filter((each) => each.textContent === words).at(-1);
  };
  const stopped = badge({ result: "asked_not_to_be_called", told_problem: true });
  const [words, look] = [stopped?.textContent, stopped?.className];
  expect(words).toBe("Asked not to be called");
  expect(look).not.toBe(badge({ told_problem: true })?.className);
});

it("says that calls have stopped only where they have, not of a stop left to Care", () => {
  const stop = { result: "asked_not_to_be_called", text: "Wants no more calls." } as const;
  expect(show(stop)).toContain(timeline.call.stopped);
  expect(show({ ...stop, led_to: [{ group: "told_booked", open: true }] })).toContain(timeline.call.stopped);
  const left = show({ ...stop, led_to: [{ group: "asked_for_person", open: true }] });
  expect(left).toContain("Wants no more calls.");
  expect(left).not.toContain(timeline.call.stopped);
});

it("says beside the note that Care took the call", () => {
  const words = show({ result: "asked_for_person", passed: "taken", text: "Wanted to go over a bill." });
  expect(words).toContain("Wanted to go over a bill. Passed to Care, who took the call.");
});

it("calls whoever gave no name by their whole number, not by its first digits", () => {
  expect(shortOf("+91 98100 04417")).toBe("+91 98100 04417");
  expect(shortOf("Rohit Malhotra")).toBe("Rohit");
  expect(shortOf("रोहित मल्होत्रा")).toBe("रोहित");
});
