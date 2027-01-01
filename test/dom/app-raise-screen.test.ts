// The form a client reports an issue on, drawn whole (apps/app/src/issues/RaiseScreen.tsx): held from Send to its answer,
// a visit the API refuses let go, the visits it offers, and what is told to one who left before its photographs went.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type Me } from "../../apps/app/src/api.ts";
import { booking, errors, issues } from "../../apps/app/src/content.ts";
import { RaiseScreen } from "../../apps/app/src/issues/RaiseScreen.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { states } from "../../packages/ui/words.ts";
import { somebodyIn } from "./app-somebody-in.ts";

/** Each file's read, ended by the test. */
const reads = vi.hoisted(() => new Map<string, (photo: Blob | null) => void>());
vi.mock("../../apps/app/src/issues/small-photo.ts", () => ({
  readable: (file: File) => new Promise((resolve) => reads.set(file.name, resolve)),
}));

const LOST = { ok: false, status: 0, code: "offline", fields: [] };
const REFERENCE = "MM-ISS-0042";
const FILED = { ok: true, body: { reference: REFERENCE } };
const visit = (id: string, date: string) => ({ id, date, type: "service", service: null, technician: null });
const PAST = ["05", "04", "03", "02", "01"].map((day) => visit(`past-${day}`, `2030-09-${day}`));
const visits = (past: object[], upcoming: object[] = []) => ({ ok: true, body: { past, upcoming } });
const log = (photos: number) => ({ ok: true, body: { issues: [{ reference: REFERENCE, photos }] } });

const report = vi.spyOn(api, "reportProblem");
const photo = vi.spyOn(api, "problemPhoto");
const problems = vi.spyOn(api, "problems");
const offered = vi.spyOn(api, "visits");

let page: HTMLElement;
let root: Root;
const settle = (during: () => void = () => undefined) =>
  act(async () => {
    during();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
const button = (label: string) => [...page.querySelectorAll("button")].find((each) => each.textContent === label);
const press = (label: string) =>
  settle(() => {
    button(label)?.click();
  });
const radios = () =>
  [...page.querySelectorAll<HTMLInputElement>("input[name=visit]")].map((each) => [
    each.closest("label")?.textContent ?? "",
    each.checked,
  ]);

/** The form opened by a link naming a category, and a visit where there is one; its words typed. */
async function opens(named = "") {
  window.history.replaceState(null, "", `/visits/issues/new?about=itching${named}`);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  const session = { me: {} as Me, offline: false, refresh: vi.fn(), reread: vi.fn(), logOut: vi.fn() };
  await settle(() => {
    root.render(createElement(SessionContext, { value: session }, createElement(RaiseScreen)));
  });
  const words = page.querySelector("textarea");
  await settle(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(words, "It itches");
    words?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const picks = (...names: string[]) =>
  settle(() => {
    const input = page.querySelector<HTMLInputElement>("input[type=file]");
    if (input === null) throw new Error("no way to pick a photograph");
    Object.defineProperty(input, "files", { configurable: true, value: names.map((name) => new File([name], name)) });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
const leaves = () => {
  act(() => {
    root.unmount();
  });
};

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  forgetKept();
  forgetSaid();
  hearSaid();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:made-up");
  for (const call of [report, photo, problems, offered]) call.mockReset();
  report.mockResolvedValue(FILED as never);
  photo.mockResolvedValue({ ok: true } as never);
  offered.mockResolvedValue(visits(PAST) as never);
});
afterEach(() => {
  leaves();
  page.remove();
});

it("is held from Send to its answer, and live again with all that was in it", async () => {
  let answer: (came: never) => void = () => undefined;
  report.mockReturnValue(new Promise<never>((resolve) => (answer = resolve)));
  await opens();
  const form = page.querySelector("textarea")?.closest("[inert]") ?? null;
  expect(form).toBeNull();
  await press(issues.raise.send);
  expect(page.querySelector("textarea")?.closest("[inert]")).not.toBeNull();
  expect(document.activeElement?.closest("[inert]") ?? null).toBeNull();
  expect(document.activeElement?.tagName).toBe("BUTTON");
  await settle(() => {
    answer(LOST as never);
  });
  expect(page.querySelector("textarea")?.closest("[inert]")).toBeNull();
  expect(page.querySelector("textarea")?.value).toBe("It itches");
  expect(page.textContent).toContain(booking.notChecked);
});

it("waits for a photograph still being read, and stops there where it cannot be, until Send is pressed again", async () => {
  await opens();
  await picks("good", "bad");
  await press(issues.raise.send);
  expect(report).not.toHaveBeenCalled();
  await settle(() => {
    reads.get("good")?.(new Blob(["1"]));
    reads.get("bad")?.(null);
  });
  expect(report).not.toHaveBeenCalled();
  expect(page.textContent).toContain(issues.raise.photoUnread);
  await press(issues.raise.send);
  expect([report.mock.calls.length, photo.mock.calls.length]).toEqual([1, 1]);
});

it("goes on once the page is left, without a photograph that could not be read, and says so", async () => {
  await opens();
  await picks("good", "bad");
  await press(issues.raise.send);
  leaves();
  await settle(() => {
    reads.get("good")?.(new Blob(["1"]));
    reads.get("bad")?.(null);
  });
  expect([report.mock.calls.length, photo.mock.calls.length]).toEqual([1, 1]);
  expect(saidNow()).toMatchObject({ words: issues.raise.photoUnread, tone: "failed" });
});

it.each([
  ["has it", log(1), null],
  ["has none", log(0), issues.raise.photoFailed],
  ["was not read", LOST, booking.notChecked],
])("once the page is left, a photograph with no answer is looked for: the log %s", async (_, read, words) => {
  photo.mockResolvedValue(LOST as never);
  problems.mockResolvedValue(read as never);
  await opens();
  await picks("front");
  await press(issues.raise.send);
  leaves();
  await settle(() => {
    reads.get("front")?.(new Blob(["1"]));
  });
  expect(saidNow()?.words ?? null).toBe(words);
});

it("lets go of a visit the API does not know as theirs, and the next press goes without it", async () => {
  report.mockResolvedValueOnce({ ok: false, status: 404, code: "not_found", fields: [] } as never);
  await opens("&visit=another");
  expect(radios().filter(([, chosen]) => chosen)).toEqual([]);
  await press(issues.raise.send);
  expect(page.textContent).toContain(issues.raise.failed);
  expect(radios().at(-1)).toEqual([issues.raise.noVisit, true]);
  await press(issues.raise.send);
  expect(report.mock.calls.map(([sent]) => sent.visit_id)).toEqual(["another", null]);
});

it("offers the last four visits and the one the link names, past them or still among those to come", async () => {
  await opens("&visit=past-01");
  expect(radios().map(([, chosen]) => chosen)).toEqual([false, false, false, false, true, false]);
  leaves();
  forgetKept();
  offered.mockResolvedValue(visits(PAST, [visit("other", "2030-10-02"), visit("closed", "2030-10-01")]) as never);
  await opens("&visit=closed");
  expect(radios().map(([, chosen]) => chosen)).toEqual([true, false, false, false, false, false]);
});

it("keeps the link's visit while the visits have not loaded, and once they have", async () => {
  offered.mockResolvedValueOnce(LOST as never);
  await opens("&visit=past-05");
  expect(page.textContent).toContain(states.failed);
  await press(errors.retry);
  expect(page.textContent).not.toContain(states.failed);
  expect(radios()[0]?.[1]).toBe(true);
  offered.mockReturnValue(new Promise(() => undefined));
  leaves();
  forgetKept();
  await opens("&visit=past-05");
  await press(issues.raise.send);
  expect(report.mock.calls.at(-1)?.[0].visit_id).toBe("past-05");
});

it("has no card of visits where there is none to choose", async () => {
  offered.mockResolvedValue(visits([]) as never);
  await opens();
  expect([radios(), page.querySelector("main")?.textContent.includes(issues.raise.noVisit)]).toEqual([[], false]);
});
