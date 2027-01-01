// The visit's drawer on the dispatch board (apps/ops/src/dispatch/BlockDrawer.tsx): its foot, and what is asked of a
// visit as a step of the drawer, never a second one over it. Every name is made up.

import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { dispatch } from "../../apps/ops/src/content.ts";
import { BlockDrawer } from "../../apps/ops/src/dispatch/BlockDrawer.tsx";
import { ChangePanel, type Changing } from "../../apps/ops/src/dispatch/ChangePanel.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan, wordsInSight } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const VISIT = "44444444-4444-4444-8444-444444444444";
const AT = "2026-09-23T03:30:00.000Z";
const copy = dispatch.drawer;

type DrawerProps = Parameters<typeof BlockDrawer>[0];
type Block = DrawerProps["job"]["block"];
const BLOCK = {
  ...{ appointment_id: VISIT, type: "service", one_visit: false, service: null, client: "Rohit M.", sector: "Sec 65" },
  ...{ pincode: "122018", badge: "prepaid", slots: 1, minutes: 90, client_note: null, starts_at: AT, begun: null },
  ...{ window: "morning", window_hours: { start: "09:00", end: "12:00" }, status: "scheduled", notice_hours: 24 },
  ...{ proposal: null, draft: false, on_a_call: { booked: null, moved: null }, drive_minutes: null, untold: null },
  person: {
    ...{ id: "p1", name: "Rohit Malhotra", mobile: "+919810000001", whatsapp_visits: false, referred_by: null },
    ...{ said_no: false, number_wrong: false },
  },
} as unknown as Block;
const NO_ACTS = { onMove: null, onMoveAnyway: null, onTold: null, onWithdraw: null, change: null, onLetIn: null };

let sentBack: boolean;
let sent: string[];

/** The visit's drawer as the board opens it, its change under way a step of it. */
function Opened({ acts, block = BLOCK }: { acts: Partial<DrawerProps>; block?: Block | undefined }) {
  const [changing, setChanging] = useState<Changing | null>(null);
  const technician = {
    technician_id: "t1",
    name: "Imran Qureshi",
    days: [],
  } as unknown as Changing["job"]["technician"];
  const job: Changing["job"] = { kind: "block", block, technician, date: "2026-09-23" };
  const ask = (change: Changing["change"]) => () => {
    setChanging({ job, change });
  };
  return createElement(BlockDrawer, {
    ...NO_ACTS,
    ...acts,
    ...(acts.onLetIn === undefined ? {} : { onLetIn: ask("let_in") }),
    job,
    onChange: (change) => {
      ask(change)();
    },
    onClose: vi.fn(),
    step:
      changing !== null &&
      createElement(ChangePanel, {
        changing,
        onClose: () => {
          setChanging(null);
        },
      }),
  });
}

async function open(acts: Partial<DrawerProps>, block?: Block): Promise<void> {
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  onTestFinished(async () => {
    act(() => {
      root.unmount();
    });
    page.remove();
    vi.unstubAllGlobals();
    await historySettled();
  });
  act(() => {
    root.render(createElement(Opened, { acts, block }));
  });
  await answered();
}

const dialogs = () => [...document.querySelectorAll("dialog[open]")];
/** The part of the drawer in sight: what it opened with, or the step it is at. */
const shown = () => dialogs()[0]?.querySelector("[data-drawer-part]:not([hidden])");
const titled = () => shown()?.querySelector("h2")?.textContent;
const named = (name: string) =>
  [...(shown()?.querySelectorAll("button") ?? [])].find((each) => [each.ariaLabel, each.textContent].includes(name));

async function press(name: string): Promise<void> {
  const button = named(name);
  if (button === undefined) throw new Error(`no button ${name} in ${wordsInSight(shown())}`);
  act(() => {
    button.focus();
    button.click();
  });
  await answered();
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  sentBack = false;
  sent = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (pathname.endsWith("/story")) {
        const door = { note: "No answer at the gate", photo: false, case_id: "55555555-5555-4555-8555-555555555555" };
        const by = { technician: "Imran Qureshi" };
        return Response.json({
          steps: [
            { kind: "check_in", at: AT, ...by, outcome: null, door: null },
            { kind: "before_photos", at: "2026-09-23T03:40:00.000Z", ...by, outcome: null, door: null },
            { kind: "outcome", at: "2026-09-23T04:40:00.000Z", ...by, outcome: "no_show", door },
          ],
          sent_back: sentBack ? [{ kind: "before_photos", reason: "Front is blurred", sent_at: AT }] : [],
          may_send_back: sentBack ? [] : ["before_photos"],
          ...{ sign_off: null, fit_approval: null },
        });
      }
      if (pathname.endsWith("/send-back")) {
        sent.push(init.body as string);
        sentBack = true;
        return new Response(null, { status: 204 });
      }
      return Response.json({ error: { code: "internal_error", request_id: "r", fields: [] } }, { status: 500 });
    }),
  );
});

it.each([
  ["cancel", copy.cancel, "Rohit Malhotra"],
  ["close", copy.closeByHand, "Rohit Malhotra"],
  ["let_in", copy.letIn, "Imran Qureshi"],
] as const)("asks to %s in the drawer itself, and Back shows it as it was", async (change, name, whose) => {
  await open(change === "let_in" ? { onLetIn: vi.fn() } : { change });
  expect(titled()).toBe("Rohit Malhotra");
  await press(name);
  expect(dialogs()).toHaveLength(1);
  expect(titled()).not.toBe("Rohit Malhotra");
  expect(titled()).toContain(whose);
  await press(DISMISS.back);
  await vi.waitFor(() => {
    expect(document.activeElement).toBe(named(name));
  });
  expect(titled()).toBe("Rohit Malhotra");
});

it("sends a step back in a step of its own, which names it, and then says why it went", async () => {
  await open({});
  await press(copy.story.sendBack.action);
  expect(dialogs()).toHaveLength(1);
  expect(titled()).toBe(copy.story.sendBack.action);
  expect(wordsInSight(shown())).toContain(copy.story.steps.before_photos);
  await press(copy.story.sendBack.confirm);
  expect(sent).toEqual([]);
  const reason = shown()?.querySelector("textarea");
  act(() => {
    if (reason) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(reason, "Front is blurred");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await press(copy.story.sendBack.confirm);
  expect(sent.map((each) => JSON.parse(each) as unknown)).toEqual([
    { step: "before_photos", reason: "Front is blurred" },
  ]);
  expect(titled()).toBe("Rohit Malhotra");
  expect(wordsInSight(shown())).toContain(copy.story.sendBack.sent("Front is blurred"));
  expect(named(copy.story.sendBack.action)).toBeUndefined();
});

it("tells what happened a step a line: when, what, by whom, and what was left at the door", async () => {
  await open({});
  const lines = [...(shown()?.querySelectorAll("section li") ?? [])].map((line) => line.textContent);
  expect(lines[0]).toBe("9:00 amArrivedImran Qureshi");
  expect(lines[2]).toBe(
    `10:10 am${copy.story.step("Closed", copy.story.outcomes.no_show)}Imran Qureshi · ${copy.story.doorNote("No answer at the gate")}`,
  );
});

it("keeps every act in the foot, the move alone in words", async () => {
  await open({ change: "cancel", onLetIn: vi.fn(), onMove: vi.fn(), onMoveAnyway: vi.fn() });
  const foot = shown()?.querySelector("[data-panel-foot]");
  const acts = [...(foot?.querySelectorAll("button") ?? [])].map((each) => each.ariaLabel ?? each.textContent);
  expect(acts).toEqual([copy.cancel, copy.letIn, copy.move]);
});

it("has no foot where nothing is theirs to do", async () => {
  await open({});
  expect(shown()?.querySelector("[data-panel-foot]")?.querySelector("a, button")).toBeNull();
});
