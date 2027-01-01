// How a save ends in the client app: its sheet closes and one message says what happened, which is still there on the
// page that opens next. Refused, the sheet stays as it was, with why above its button.

import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type Issue, type Me } from "../../apps/app/src/api.ts";
import { DisputeSheet } from "../../apps/app/src/booking/DisputeSheet.tsx";
import { NoteSheet } from "../../apps/app/src/booking/NoteSheet.tsx";
import { dispute, home, issues, missing, note, profile } from "../../apps/app/src/content.ts";
import { ProposedMove } from "../../apps/app/src/home/ProposedMove.tsx";
import { IssueActions } from "../../apps/app/src/issues/IssueActions.tsx";
import { DataCard } from "../../apps/app/src/profile/DataCard.tsx";
import { readAndDraw } from "../../apps/app/src/profile/useProfile.ts";
import { UsageLine } from "../../apps/app/src/profile/UsageLine.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { SAID } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLElement;
let root: Root;
const onSaved = vi.fn();
const onClose = vi.fn();
const session = { me: {} as Me, offline: false, refresh: vi.fn(), reread: vi.fn(), logOut: vi.fn() };

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));

async function show(screen: ReactElement): Promise<void> {
  act(() => {
    root.render(createElement(SessionContext, { value: session }, screen, createElement(Messages)));
  });
  await settle();
}

/** The page a sheet is over, which takes it away as it is told that it has closed. */
function Beneath({ sheet }: { sheet: (away: (disputed?: boolean) => void) => ReactElement }) {
  const [open, setOpen] = useState(true);
  const away = (disputed?: boolean) => {
    setOpen(false);
    onClose(disputed);
  };
  return open ? sheet(away) : null;
}

const noteSheet = (initial: string | null) =>
  createElement(Beneath, {
    sheet: (away) =>
      createElement(NoteSheet, {
        visitId: "v-1",
        technician: "Imran",
        initial,
        message: "Note: ",
        onSaved,
        onClose: away,
      }),
  });
const disputeSheet = () =>
  createElement(Beneath, { sheet: (away) => createElement(DisputeSheet, { visitId: "v-1", onClose: away }) });

const box = () => page.querySelector("textarea");

function write(words: string): void {
  const written = box();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(written, words);
    written?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function press(label: string): Promise<void> {
  const button = [...page.querySelectorAll("button")].find((each) => each.textContent === label);
  act(() => {
    button?.click();
  });
  await settle();
}

const kept = (words: string) => ({ ok: true, body: { note: words } }) as never;
const refused = (code: string) => ({ ok: false, status: 409, code }) as never;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  forgetSaid();
  hearSaid();
  openDialogsAsJsdomCan();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("says a first note is saved, with no Undo, and says it still on the next page", async () => {
  vi.spyOn(api, "note").mockResolvedValue(kept("Ring once"));
  await show(noteSheet(null));
  write("Ring once");
  await press(note.save);
  expect(page.querySelector("dialog[open]")).toBeNull();
  expect(onSaved).toHaveBeenCalledWith("Ring once");
  expect(saidNow()).toMatchObject({ words: SAID.saved, undo: undefined });

  await show(createElement("h1", null, "Another page"));
  expect(document.body.textContent).toContain(SAID.saved);
});

// The browser may say that a dialog has closed before React has drawn that the save is over, and a sheet still held is
// opened again: a saved note stood open as if it had not been.
it.each([
  ["a note", () => noteSheet(null), note.save],
  ["a dispute", disputeSheet, dispute.send],
])("closes the sheet of %s once it is kept, however soon the browser says so", async (_, sheet, button) => {
  vi.spyOn(api, "note").mockResolvedValue(kept("Ring once"));
  vi.spyOn(api, "dispute").mockResolvedValue({ ok: true } as never);
  Reflect.set(HTMLDialogElement.prototype, "close", function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  });
  await show(sheet());
  write("Ring once");
  await press(button);
  expect(page.querySelector("dialog")).toBeNull();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("puts the note before back with Undo, and tells its card", async () => {
  const sent = vi.spyOn(api, "note").mockImplementation((_, words) => Promise.resolve(kept(words)));
  await show(noteSheet("Ring once"));
  write("Knock");
  await press(note.save);
  expect(await saidNow()?.undo?.()).toBeNull();
  expect(sent.mock.calls.map(([, words]) => words)).toEqual(["Knock", "Ring once"]);
  expect(onSaved.mock.calls).toEqual([["Knock"], ["Ring once"]]);
});

it("offers an Undo that failed again, unless the note is now ops' to keep", async () => {
  const sent = vi.spyOn(api, "note").mockResolvedValueOnce(kept("Knock"));
  await show(noteSheet("Ring once"));
  write("Knock");
  await press(note.save);
  const undo = saidNow()?.undo;
  sent.mockResolvedValueOnce(refused("internal"));
  expect(await undo?.()).toMatchObject({ words: note.failed });
  sent.mockResolvedValueOnce(refused("ops_assisted"));
  expect(await undo?.()).toBe(note.withOps);
});

it.each([
  ["internal", note.failed],
  ["ops_assisted", note.withOps],
])("keeps a note refused as %s in its box, with why and the way to WhatsApp", async (code, why) => {
  vi.spyOn(api, "note").mockResolvedValue(refused(code));
  await show(noteSheet(null));
  write("Ring once");
  await press(note.save);
  expect([box()?.value, page.querySelector("[role=alert]")?.textContent]).toEqual(["Ring once", why]);
  const chat = page.querySelector<HTMLAnchorElement>("a[target=_blank]");
  expect(chat?.textContent).toBe(note.whatsapp);
  expect(decodeURIComponent(chat?.href ?? "")).toContain("Ring once");
  expect(saidNow()).toBeNull();

  // Emptied and pressed again, what is missing takes the refusal's place.
  write("");
  await press(note.save);
  expect(page.textContent).toContain(missing.noteWords);
  expect(page.textContent).not.toContain(why);
});

it("sends nothing while a box is empty, marks it and goes to it", async () => {
  const notes = vi.spyOn(api, "note");
  await show(noteSheet(null));
  await press(note.save);
  expect(notes).not.toHaveBeenCalled();
  expect([box()?.getAttribute("aria-invalid"), document.activeElement]).toEqual(["true", box()]);

  const disputes = vi.spyOn(api, "dispute");
  await show(disputeSheet());
  await press(dispute.send);
  expect(disputes).not.toHaveBeenCalled();
  expect(page.textContent).toContain(missing.disputeWhy);
});

it.each([
  ["sent", { ok: true, body: { state: "open" } }, dispute.sent],
  ["already raised", { ok: false, status: 409, code: "already_disputed" }, dispute.already],
])("closes on a dispute %s, and says so", async (_, came, words) => {
  vi.spyOn(api, "dispute").mockResolvedValue(came as never);
  await show(disputeSheet());
  write("I was home");
  await press(dispute.send);
  expect(saidNow()?.words).toBe(words);
  expect(page.querySelector("dialog")).toBeNull();
  expect(onClose).toHaveBeenCalledWith(true);
});

it("keeps a refused dispute's words, with why above its button", async () => {
  vi.spyOn(api, "dispute").mockResolvedValue(refused("internal"));
  await show(disputeSheet());
  write("I was home");
  await press(dispute.send);
  expect([box()?.value, page.querySelector("[role=alert]")?.textContent]).toEqual(["I was home", dispute.failed]);
  expect(onClose).not.toHaveBeenCalled();
});

it("turns the usage switch back with Undo, and offers an Undo that failed again", async () => {
  const sent = vi
    .spyOn(api, "measureUsage")
    .mockImplementation((measured) => Promise.resolve({ ok: true, body: { measured } } as never));
  await show(createElement(UsageLine, { measured: true, onSwitched: vi.fn() }));
  const turns = page.querySelector<HTMLElement>("[role=switch]");
  act(() => {
    turns?.click();
  });
  await settle();
  expect([turns?.getAttribute("aria-checked"), saidNow()?.words]).toEqual(["false", SAID.saved]);
  const undo = saidNow()?.undo;

  sent.mockResolvedValueOnce(refused("internal"));
  expect(await act(async () => undo?.())).toMatchObject({ words: profile.switchFailed });
  expect(await act(async () => undo?.())).toBeNull();
  expect([turns?.getAttribute("aria-checked"), sent.mock.calls]).toEqual(["true", [[false], [true], [true]]]);
});

it("says a concern was sent and offers another, and keeps one refused", async () => {
  const sent = vi.spyOn(api, "raiseGrievance").mockResolvedValueOnce(refused("internal"));
  vi.spyOn(api, "profile").mockResolvedValue({ ok: true, body: { grievances: [] } } as never);
  await show(createElement(DataCard, { grievances: [], answerDays: 30, read: () => readAndDraw(vi.fn()) }));
  await press(profile.data.raise);
  await press(profile.data.send);
  expect(sent).not.toHaveBeenCalled();
  expect(page.textContent).toContain(missing.concernWords);

  write("Who sees my photos?");
  await press(profile.data.send);
  expect([box()?.value, page.querySelector("[role=alert]")?.textContent]).toEqual([
    "Who sees my photos?",
    profile.data.failed,
  ]);
  sent.mockResolvedValueOnce({ ok: true, body: {} } as never);
  await press(profile.data.send);
  expect([box(), saidNow()?.words]).toEqual([null, profile.data.sent(30)]);
  await press(profile.data.raise);
  expect(box()?.value).toBe("");
});

it("says an update on an issue was added, and one said to be sorted in its log's words", async () => {
  const issue = { state: "open", photos: 0, events: [] } as unknown as Issue;
  const update = vi.spyOn(api, "updateProblem").mockResolvedValue({ ok: true } as never);
  vi.spyOn(api, "problemSorted").mockResolvedValue({ ok: true } as never);
  await show(createElement(IssueActions, { issue, reference: "MM-ISS-0042", onChanged: vi.fn() }));
  await press(issues.page.send);
  expect(update).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(box());
  await press(issues.page.sorted);
  expect(saidNow()?.words).toBe(issues.sorted);
  write("It lifts again");
  await press(issues.page.send);
  expect([box()?.value, saidNow()?.words]).toEqual(["", SAID.added]);
});

it("says a proposed time was taken up, or in red why it could not be", async () => {
  const proposal = { date: "2027-01-14", hours: { start: "10:00", end: "10:30" }, technician: null } as never;
  const accept = vi.spyOn(api, "acceptProposedMove").mockResolvedValueOnce(refused("internal"));
  await show(createElement(ProposedMove, { visitId: "v-1", proposal }));
  const button = page.querySelector("button")?.textContent ?? "";
  await press(button);
  expect(page.querySelector("[role=alert]")?.textContent).toBe(home.proposal.failed);
  accept.mockResolvedValueOnce({ ok: true } as never);
  await press(button);
  expect([page.querySelector("[role=alert]"), saidNow()?.words]).toEqual([null, SAID.saved]);
});
