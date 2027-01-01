// One issue's page (apps/app/src/issues/IssueScreen.tsx, IssueActions.tsx) as it is read again while it is open: what is
// typed stays, what was shown is not taken away, and a photograph said not to have uploaded is said only while it is so.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type Issue, type Me } from "../../apps/app/src/api.ts";
import { booking, issues } from "../../apps/app/src/content.ts";
import { fileReport } from "../../apps/app/src/issues/file-report.ts";
import { IssueScreen } from "../../apps/app/src/issues/IssueScreen.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { somebodyIn } from "./app-somebody-in.ts";

vi.mock("../../apps/app/src/issues/small-photo.ts", () => ({ readable: (file: File) => Promise.resolve(file) }));
vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: vi.fn() }));

const copy = issues.page;
const LOST = { ok: false, status: 0, code: "offline", fields: [] };
const REFERENCE = "MM-ISS-0042";
const event = (kind: string, text: string | null) => ({ at: "2030-09-19T04:30:00.000Z", kind, name: null, text });

const problems = vi.spyOn(api, "problems");
const update = vi.spyOn(api, "updateProblem");
const reopen = vi.spyOn(api, "reopenProblem");
const sorted = vi.spyOn(api, "problemSorted");
const report = vi.spyOn(api, "reportProblem");
const photo = vi.spyOn(api, "problemPhoto");

/** The issue as the API has it, and whether it can be read. */
let now: { state: Issue["state"]; words: string[]; photos: number; read: boolean };
let page: HTMLElement;
let root: Root;
const settle = (during: () => void = () => undefined) =>
  act(async () => {
    during();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
/** The app comes back into view, which reads the page again. */
const comesBack = () =>
  settle(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
const labels = () => [...page.querySelectorAll("main button")].map((each) => each.textContent);
const press = (label: string) =>
  settle(() => {
    [...page.querySelectorAll("button")].find((each) => each.textContent === label)?.click();
  });
const picks = (name: string) =>
  settle(() => {
    const pick = page.querySelector("input[type=file]");
    if (pick === null) throw new Error("no way to add a photograph");
    Object.defineProperty(pick, "files", { value: [new File([name], name)], configurable: true });
    pick.dispatchEvent(new Event("change", { bubbles: true }));
  });
const types = (words: string) =>
  settle(() => {
    const box = page.querySelector("textarea");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, words);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });

async function opens(query = "") {
  window.history.replaceState(null, "", `/visits/issues/${REFERENCE}${query}`);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  const session = { me: {} as Me, offline: false, refresh: vi.fn(), reread: vi.fn(), logOut: vi.fn() };
  await settle(() => {
    root.render(createElement(SessionContext, { value: session }, createElement(IssueScreen, { id: REFERENCE })));
  });
}

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  forgetKept();
  forgetSaid();
  hearSaid();
  now = { state: "open", words: ["It lifts"], photos: 0, read: true };
  for (const call of [problems, update, reopen, sorted, report, photo]) call.mockReset();
  problems.mockImplementation(() => {
    const events = now.words.map((text) => event("you", text));
    const issue = { kind: "report", id: "1", reference: REFERENCE, category: "itching", visit_id: null, text: null };
    const body = {
      issues: [{ ...issue, state: now.state, photos: now.photos, events, raised_at: event("you", "").at }],
    };
    return Promise.resolve((now.read ? { ok: true, body } : LOST) as never);
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("keeps what it shows, and the words typed, through a read that fails", async () => {
  await opens();
  await types("Any news?");
  now.read = false;
  await comesBack();
  expect(problems.mock.calls.length).toBeGreaterThan(1);
  expect(page.textContent).toContain("It lifts");
  expect(page.querySelector("textarea")?.value).toBe("Any news?");
});

it("settled by us while words are typed, it keeps them and sends them, and nothing else is offered", async () => {
  update.mockResolvedValue({ ok: true } as never);
  await opens();
  expect(labels()).toContain(copy.sorted);
  await types("Any news?");
  now.state = "resolved";
  await comesBack();
  expect(page.querySelector("textarea")?.value).toBe("Any news?");
  expect([labels().includes(copy.sorted), labels().includes(copy.again)]).toEqual([false, false]);
  await press(copy.send);
  expect(update.mock.calls.map(([, words]) => words)).toEqual(["Any news?"]);
});

it("settled by us with nothing typed, it offers to say it is happening again", async () => {
  await opens();
  now.state = "resolved";
  await comesBack();
  expect([labels(), page.querySelector("textarea")]).toEqual([[copy.again], null]);
});

it("an update whose answer was lost is kept in the box, or done where the log has it", async () => {
  update.mockResolvedValue(LOST as never);
  await opens();
  await types("Any news?");
  await press(copy.send);
  expect(page.textContent).toContain(copy.failed);
  expect(page.querySelector("textarea")?.value).toBe("Any news?");
  now.read = false;
  await press(copy.send);
  expect(page.textContent).toContain(booking.notChecked);
  [now.read, now.words] = [true, ["It lifts", "Any news?"]];
  const sent = update.mock.calls.length;
  await press(copy.send);
  expect([update.mock.calls.length, page.querySelector("textarea")?.value]).toEqual([sent, ""]);
});

it("opened again while an update is on its way, it sends nothing beside it, and shows it once it is there", async () => {
  let answer: () => void = () => undefined;
  update.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = () => {
          now.words.push("Any news?");
          resolve({ ok: true } as never);
        };
      }),
  );
  await opens();
  await types("Any news?");
  await press(copy.send);
  act(() => {
    root.unmount();
  });
  page.remove();
  await opens();
  await types("Any news?");
  await press(copy.send);
  await press(copy.sorted);
  expect([update.mock.calls.length, sorted.mock.calls.length]).toEqual([1, 0]);
  expect(page.querySelector<HTMLInputElement>("input[type=file]")?.disabled).toBe(true);
  await settle(() => {
    answer();
  });
  expect(page.querySelector("ol")?.textContent).toContain("Any news?");
  expect(page.querySelector<HTMLInputElement>("input[type=file]")?.disabled).toBe(false);
  // Typed again since and pressed, it is another.
  await press(copy.send);
  expect(update).toHaveBeenCalledTimes(2);
});

it.each([
  ["taken", { ok: true }],
  ["there, its answer lost", LOST],
])("a photograph lost after the form's own, %s, is sent again and never taken for it", async (_, answered) => {
  let answer: () => void = () => undefined;
  report.mockResolvedValue({ ok: true, body: { reference: REFERENCE } } as never);
  photo.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => {
          [now.photos, now.read] = [1, false];
          resolve(answered as never);
        };
      }),
  );
  const filed = fileReport({ about: "itching", visit: null, text: "It lifts" }, [new Blob(["front"])]);
  // The form is left, and the issue opened while its photograph is on its way; then the signal goes.
  await opens();
  await settle(() => {
    answer();
  });
  await filed;
  photo.mockResolvedValue(LOST as never);
  await picks("crown");
  expect(page.textContent).toContain(booking.notChecked);
  const sent = photo.mock.calls.length;
  now.read = true;
  await picks("crown");
  expect(photo.mock.calls.length).toBe(sent + 1);
  expect(page.textContent).toContain(copy.failed);
});

it("It's sorted, its answer lost, is done where the log has it settled", async () => {
  sorted.mockImplementation(() => {
    now.state = "resolved";
    return Promise.resolve(LOST as never);
  });
  await opens();
  await press(copy.sorted);
  expect(saidNow()).toMatchObject({ words: issues.sorted });
  expect(labels()).toEqual([copy.again]);
});

it("says a photograph did not upload only while the report holds fewer than were sent", async () => {
  now.photos = 1;
  await opens("?photos=2");
  expect(page.textContent).toContain(issues.raise.photoFailed);
  now.photos = 2;
  await comesBack();
  expect(page.textContent).not.toContain(issues.raise.photoFailed);
});
