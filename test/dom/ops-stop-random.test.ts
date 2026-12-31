// A technician's phones stopped, and sign-in allowed again here or elsewhere, by chance, the same for each seed, the
// roster read after a stop answering at once, late or never (apps/ops/src/technicians/TechnicianPhones.tsx): the page
// doubts the last phone stopped where the roster does not have it stopped, and no other. Every name is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { READ_WAITS_MS } from "../../apps/ops/src/lib/may-be-in.ts";
import { TechnicianScreen } from "../../apps/ops/src/technicians/TechnicianScreen.tsx";
import { TECHNICIANS } from "../../e2e/ops/fixtures/technicians.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const copy = technicians.phones;
const [IMRAN, ...OTHERS] = TECHNICIANS.technicians;
const [PHONE] = IMRAN?.devices ?? [];
if (IMRAN === undefined || PHONE === undefined) throw new Error("the fixture has no technician with a phone");
const AT = "2027-09-22T06:00:00.000Z";
const PHONES = [
  { ...PHONE, device_id: "0000-aa11", label: "Chrome on Android" },
  { ...PHONE, device_id: "0000-bb22", label: "Safari on iPhone" },
].map((phone) => ({
  ...phone,
  revoked_at: null,
  signed_in: true,
  name: copy.label(phone.label, phone.device_id.slice(-4)),
}));

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** What the API holds: the phones revoked, and whether a code signs them in. */
let revoked: Set<string>;
let isStopped: boolean;
/** How the roster answers, and the answers still to come where it is late. */
let answers: "now" | "late" | "never";
let waiting: (() => void)[];
/** What a colleague does between a stop and the roster read after it. */
let meanwhile: () => void;

const roster = () => ({
  ...TECHNICIANS,
  technicians: [
    {
      ...IMRAN,
      sign_in_stopped_at: isStopped ? AT : null,
      devices: PHONES.map(({ name: _name, ...phone }) =>
        revoked.has(phone.device_id) ? { ...phone, revoked_at: AT, signed_in: false } : phone,
      ),
    },
    ...OTHERS,
  ],
});

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  openDialogsAsJsdomCan();
  forgetKept();
  [revoked, isStopped, answers, waiting, meanwhile] = [new Set(), false, "now", [], () => undefined];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", async (url) => {
      const device = /devices\/([^/]+)\/revoke$/.exec(url)?.[1];
      if (device !== undefined) {
        revoked.add(device);
        isStopped = true;
        meanwhile();
        return Response.json({ revoked_at: AT });
      }
      if (url.endsWith("/allow-sign-in")) {
        isStopped = false;
        return Response.json({ allowed: true });
      }
      if (url !== "/api/technicians" || answers === "never") return notTheApi();
      if (answers === "late") await new Promise<void>((resolve) => waiting.push(resolve));
      return Response.json(roster());
    }),
  );
});

const passes = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (words: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === words,
  );
async function press(words: string) {
  act(() => button(words)?.click());
  await passes(600);
  await historySettled();
}

async function drawn() {
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  onTestFinished(async () => {
    act(() => {
      root.unmount();
    });
    // A roster still to come would be what the next page waits for.
    for (const each of waiting) each();
    await vi.advanceTimersByTimeAsync(READ_WAITS_MS);
    await historySettled();
    page.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const none = () => undefined;
  const head = { setSub: none, setOver: none, setHeading: none, setRecord: none, setRecordHead: none, aside: null };
  await act(async () => {
    const screen = createElement(TechnicianScreen, { technicianId: IMRAN?.id ?? "", tab: "phones" });
    root.render(createElement(PageHead, { value: { ...head, actions: null } }, screen));
    await vi.advanceTimersByTimeAsync(10);
  });
  return page;
}

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))(
  "doubts only a stop that did not stand, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const page = await drawn();
    const steps: string[] = [];
    /** The last phone stopped, while nothing else was done since; and the one the page should doubt. */
    let last: string | null = null;
    let isHeard = true;
    let doubted: string | null = null;
    const stands = (device: string) => isStopped && revoked.has(device);

    for (let step = 0; step < 9; step += 1) {
      const roll = next();
      const phone = PHONES[next() < 0.5 ? 0 : 1];
      if (phone === undefined) throw new Error("no phone");
      const revoke = copy.revokeLabel(phone.name, IMRAN.name);
      if (roll < 0.5 && button(revoke) !== undefined) {
        const chance = next();
        answers = chance < 0.4 ? "now" : chance < 0.8 ? "late" : "never";
        const other = next();
        // Sign-in allowed again elsewhere, and the phone perhaps signed in on again.
        meanwhile = () => {
          if (other < 0.5) isStopped = false;
          if (other < 0.25) revoked.delete(phone.device_id);
        };
        await press(revoke);
        await press(copy.confirm);
        if (answers === "late") await passes(READ_WAITS_MS);
        [last, isHeard] = [phone.device_id, answers !== "late"];
        doubted = answers === "never" || (answers === "now" && !stands(phone.device_id)) ? phone.device_id : null;
        steps.push(`stop ${phone.name}, the roster ${answers}, a colleague ${other < 0.5 ? "allows" : "does nothing"}`);
      } else if (roll < 0.7 && button(copy.allow) !== undefined) {
        await press(copy.allow);
        [last, isHeard, doubted] = [null, true, null];
        steps.push("allow");
      } else if (waiting.length > 0) {
        answers = "now";
        const come = waiting.splice(0);
        for (const each of come) each();
        await passes(600);
        if (last !== null && !isHeard) doubted = stands(last) ? null : last;
        isHeard = true;
        steps.push("the late roster comes");
      }
      // The page's own read, once a write settles.
      await passes(1500);
      for (const { device_id, name } of PHONES) {
        const row = [...page.querySelectorAll("li")].find((each) => each.textContent.includes(name));
        const where = `seed ${String(seed)}: ${steps.join("; ")}: ${name}`;
        expect(row?.textContent.includes(copy.errors.unconfirmed), where).toBe(device_id === doubted);
        if (device_id === doubted) expect(button(copy.revokeLabel(name, IMRAN.name)), where).toBeDefined();
      }
      expect(document.querySelector("dialog"), steps.join("; ")).toBeNull();
    }
  },
);
