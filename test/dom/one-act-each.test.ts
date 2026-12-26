// An answer is said at the press it answers, and closes nothing else begun meanwhile: a launch looked at in Areas
// (apps/ops/src/areas/Waiting.tsx), who has a task (apps/ops/src/tasks/TaskActions.tsx), and a client's report, its
// photograph and its words (apps/app/src/issues/IssueActions.tsx). Every name and number is made up.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Issue } from "../../apps/app/src/api.ts";
import { issues, live } from "../../apps/app/src/content.ts";
import { FitApprovalPanel } from "../../apps/app/src/home/FitApprovalPanel.tsx";
import { SignOffPanel } from "../../apps/app/src/home/SignOffPanel.tsx";
import { IssueActions } from "../../apps/app/src/issues/IssueActions.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import type { Task } from "../../apps/ops/src/api.ts";
import { useLaunch } from "../../apps/ops/src/areas/Waiting.tsx";
import { StaffNotes } from "../../apps/ops/src/clients/StaffNotes.tsx";
import { staffNotes } from "../../apps/ops/src/content/client-notes.ts";
import { useWriting } from "../../apps/ops/src/care/Composer.tsx";
import { tasks } from "../../apps/ops/src/content.ts";
import { TaskActions } from "../../apps/ops/src/tasks/TaskActions.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered, renderHook } from "./render-hook.ts";

vi.mock("../../apps/app/src/issues/RaisePhotos.tsx", () => ({ small: (file: File) => Promise.resolve(file) }));

const ANIL = "anil@maneman.in";
const SUBJECT = "Manoj Iyer";
const REFUSED = () => Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 });

let page: HTMLDivElement;
let root: Root;
/** Each call out, by its path, answered when the test says. */
let out: { path: string; answer: (response: Response) => void }[];

const answer = async (path: string, response: Response) => {
  await act(async () => {
    out.find((each) => each.path.includes(path))?.answer(response);
    await Promise.resolve();
  });
  await answered();
};
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.trim().startsWith(words));
const press = async (words: string) => {
  act(() => {
    button(words)?.click();
  });
  await answered();
};

drawMessages();

beforeEach(() => {
  openDialogsAsJsdomCan();
  out = [];
  vi.stubGlobal(
    "fetch",
    (url: string) =>
      new Promise<Response>((resolve) => {
        out.push({ path: new URL(url, "https://ops.maneman.test").pathname, answer: resolve });
      }),
  );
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

it.each(["taken", "refused"])("asks about the launch pressed last, the one before it %s late", async (how) => {
  type Area = Parameters<ReturnType<typeof useLaunch>["preview"]>[0];
  const area = (pincode: string) => ({ pincode, waiting: 1, launched_at: null }) as unknown as Area;
  const hook = renderHook(() => useLaunch("2027-03-01", () => undefined));
  act(() => {
    void hook.current().preview(area("122001"));
    void hook.current().preview(area("122002"));
  });
  await answer("122002", Response.json({ alerts: 2 }));
  await answer("122001", how === "taken" ? Response.json({ alerts: 9 }) : REFUSED());
  expect(hook.current().launching).toMatchObject({ area: { pincode: "122002" }, preview: { alerts: 2 } });
  expect(hook.current().refused).toBeNull();
});

it.each(["taken", "refused"])("keeps the task's drawer opened since, as Take is %s", async (how) => {
  const task = {
    id: "96000000-0000-4000-8000-000000000071",
    person: { id: "22000000-0000-4000-8000-000000000030", name: SUBJECT },
    facts: { group: "callback" },
    detail: null,
    since: "2027-09-16T07:30:00.000Z",
    due: "2027-09-17T07:30:00.000Z",
    owner: null,
  } as unknown as Task;
  const onOwner = vi.fn();
  act(() => {
    root.render(
      createElement(TaskActions, {
        ...{ group: "callback", task, subject: SUBJECT, owner: null, me: ANIL, staff: [ANIL], mayOwn: true },
        ...{ closable: true, onOwner, onClosed: () => undefined },
      }),
    );
  });
  await press(tasks.owner.take);
  await press(tasks.owner.give);
  // The drawer's own part loads as it is first opened.
  await vi.waitFor(async () => {
    await answered();
    expect(document.querySelector("dialog[open]") !== null).toBe(true);
  });
  await answer("owner", how === "taken" ? Response.json({ owner: ANIL }) : REFUSED());
  expect(document.querySelector("dialog[open]")).not.toBeNull();
  expect(onOwner).toHaveBeenCalledTimes(how === "taken" ? 1 : 0);
  // Pressed again now, it would undo what is being done.
  expect(document.querySelector("[data-messages] button")).toBeNull();
});

it("says a photograph's refusal beneath it, and an update that lands leaves it there", async () => {
  const issue = { state: "open", photos: 0 } as unknown as Issue;
  act(() => {
    root.render(createElement(IssueActions, { issue, reference: "MM-1", onChanged: () => undefined }));
  });
  const box = page.querySelector("textarea");
  act(() => {
    if (box === null) return;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "It lifts at the left.");
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const pick = page.querySelector<HTMLInputElement>('input[type="file"]');
  act(() => {
    if (pick === null) return;
    Object.defineProperty(pick, "files", { value: [new File(["photo"], "a.jpg", { type: "image/jpeg" })] });
    pick.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await answered();
  await press(issues.page.send);
  await answer("photo", REFUSED());
  const refusal = page.querySelector("[role=alert]");
  expect(refusal?.textContent).toBe(issues.page.failed);
  expect((refusal?.compareDocumentPosition(box as Node) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const update = out.find((each) => !each.path.includes("photo"));
  await answer(update?.path ?? "", Response.json({}));
  expect(page.querySelectorAll("[role=alert]")).toHaveLength(1);
});

/** A panel of Home's card, for the visit under way. */
const onHome = (panel: typeof SignOffPanel | typeof FitApprovalPanel, visit: object) => {
  const session = { me: { guarantee_days: 30 }, refresh: () => undefined } as unknown as ContextType<
    typeof SessionContext
  >;
  const drawn = createElement(panel, {
    visit: { id: "v-1", type: "first_fit", ...visit } as never,
    technician: "Imran",
  });
  act(() => {
    root.render(createElement(SessionContext, { value: session }, drawn));
  });
};
const failedLines = () => [...page.querySelectorAll("[role=alert]")].map((each) => each.textContent);

it("holds Not right while Happy is on its way, and does not say one's refusal under the other", async () => {
  const copy = live.signOff;
  onHome(SignOffPanel, { sign_off: { state: "asked", asks: 1, flag_text: null, signed_at: null } });
  for (const check of Object.values(copy.checks)) await press(check);
  await press(copy.happy);
  await press(copy.notRight);
  expect(page.querySelector("textarea")).toBeNull();
  await answer("sign-off", REFUSED());
  expect(failedLines()).toEqual([copy.failed]);
  await press(copy.notRight);
  expect(page.querySelector("textarea")).not.toBeNull();
  expect(failedLines()).toEqual([]);
});

it("does not say a payment failed while the hair patch is being sent back", async () => {
  const copy = live.fitApproval;
  const price = { amount: 100, amount_ex_gst: 100, gst_percent: 0 };
  onHome(FitApprovalPanel, {
    fit_approval: { state: "asked", price, list_price: price, parts: null, add_ons: [], code: null, advance: null },
  });
  await press(copy.pay("Rs. 1"));
  await answer("fit-approval/pay", REFUSED());
  expect(failedLines()).toEqual([copy.failed]);
  await press(copy.notThisOne);
  expect(failedLines()).toEqual([]);
});

it("keeps the note begun while a reply was on its way", async () => {
  const hook = renderHook(() => useWriting("c-1", false, () => undefined));
  act(() => {
    hook.current().setText("On our way.");
  });
  act(() => {
    void hook.current().send();
  });
  await answered();
  act(() => {
    hook.current().setText("Prefers mornings");
  });
  await answer("", Response.json({ conversation: { no_contact: false }, items: [] }));
  expect(hook.current().busy).toBe(false);
  expect(hook.current().text).toBe("Prefers mornings");
});

it.each(["taken", "refused"])("keeps the note taken up since open, the one before it %s", async (how) => {
  const note = (id: string, body: string) => ({ id, body, written_by: ANIL, written_at: "2027-03-01T05:00:00.000Z" });
  const notes = [note("n-1", "Parks at the back"), note("n-2", "Has a dog")];
  act(() => {
    root.render(createElement(StaffNotes, { clientId: "22000000-0000-4000-8000-000000000030" }));
  });
  await answer("notes", Response.json({ notes }));
  await press(staffNotes.change);
  out = [];
  await press(staffNotes.save);
  await press(staffNotes.change);
  expect(page.querySelector("textarea")?.value).toBe("Has a dog");
  await answer("notes", how === "taken" ? Response.json({ notes }) : REFUSED());
  expect(page.querySelector("textarea")?.value).toBe("Has a dog");
  const said = document.querySelector("[data-messages]")?.textContent ?? "";
  expect(said).toContain(how === "taken" ? "Saved" : staffNotes.errors.unknown);
});
