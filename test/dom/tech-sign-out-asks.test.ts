// Sign out on Me (apps/tech/src/me/MeScreen.tsx): it wipes the phone, so it asks first while anything is on it, counted
// as unsent or not. A photograph taken at the door and a write sent too early are in no count.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { me } from "../../apps/tech/src/content.ts";
import { OutboxContext } from "../../apps/tech/src/lib/useOutbox.ts";
import { MeScreen } from "../../apps/tech/src/me/MeScreen.tsx";
import { SessionContext } from "../../apps/tech/src/session.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

type Waiting = ContextType<typeof OutboxContext>;

const JOB = "22222222-2222-4222-8222-222222222221";
const EMPTY: Waiting = { events: [], frames: [], read: true, lost: false, landed: 0 };
const AT_THE_DOOR = { id: "f1", job_id: JOB, phase: "door", angle: "door", kept_at: 1 };
const TOO_EARLY = { seq: 1, event_id: "e1", job_id: JOB, kind: "arrived", state: "early" };

let page: HTMLDivElement;
let root: Root;
const signOut = vi.fn(() => Promise.resolve("signed-out" as const));

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", () => new Promise(() => undefined)),
  );
  signOut.mockClear();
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

/** Me with this on the phone, and Sign out pressed; what the question says, or null where none is asked. */
async function pressedWith(waiting: Waiting): Promise<string | null> {
  const session = {
    me: { name: "Imran Qureshi", grade: "senior", city: "Delhi", mobile: null },
    offline: false,
    signOut,
  } as unknown as ContextType<typeof SessionContext>;
  const screen = createElement(OutboxContext, { value: waiting }, createElement(MeScreen));
  act(() => {
    root.render(createElement(SessionContext, { value: session }, screen));
  });
  const button = [...page.querySelectorAll("button")].find((each) => each.textContent === me.signOut);
  if (button === undefined) throw new Error("No Sign out");
  await act(async () => {
    button.click();
    await answered();
  });
  return document.querySelector("dialog[open]")?.textContent ?? null;
}

it.each([
  ["a photograph taken at the door", { frames: [AT_THE_DOOR] }],
  ["a write sent too early", { events: [TOO_EARLY] }],
])("asks before a sign-out would lose %s, and signs nobody out yet", async (_name, held) => {
  expect(await pressedWith({ ...EMPTY, ...held } as unknown as Waiting)).toContain(me.sheet.unknown);
  expect(signOut).not.toHaveBeenCalled();
});

it("signs out at one press with nothing on the phone", async () => {
  expect(await pressedWith(EMPTY)).toBeNull();
  expect(signOut).toHaveBeenCalledTimes(1);
});
