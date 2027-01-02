// A technician's phones stopped, and sign-in allowed again here or elsewhere, by chance, the same for each seed, the
// roster read after a stop answering at once, late, late with nothing, or never, and the page's own read after it or not
// (apps/ops/src/technicians/TechnicianPhones.tsx): the page doubts each phone stopped here until a roster has it stopped,
// and says one is revoked only as the last roster had it, or while its own is still to come. Every name is made up.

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
/** How the roster answers the read a stop makes, whether it answers the page's own, and the answers still to come. */
let answers: "now" | "late" | "never";
let isOwnRead: boolean;
let waiting: ((isAnswered: boolean) => void)[];
/** Whether the next read is the one a stop makes. */
let isStops: boolean;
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
  [isOwnRead, isStops] = [true, false];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", async (url) => {
      const device = /devices\/([^/]+)\/revoke$/.exec(url)?.[1];
      if (device !== undefined) {
        revoked.add(device);
        isStopped = true;
        isStops = true;
        meanwhile();
        return Response.json({ revoked_at: AT });
      }
      if (url.endsWith("/allow-sign-in")) {
        isStopped = false;
        return Response.json({ allowed: true });
      }
      if (url !== "/api/technicians") return notTheApi();
      const how = isStops ? answers : isOwnRead ? "now" : "never";
      isStops = false;
      // As it stood when it was asked, however late it comes.
      const body = roster();
      const isAnswered =
        how === "late" ? await new Promise<boolean>((resolve) => waiting.push(resolve)) : how === "now";
      return isAnswered ? Response.json(body) : notTheApi();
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
    for (const each of waiting) each(true);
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

interface Held {
  readonly isStopped: boolean;
  readonly revoked: ReadonlySet<string>;
}

it.each(Array.from({ length: 60 }, (_, nth) => nth + 1))(
  "doubts each stop no roster has standing, and no other, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const page = await drawn();
    const steps: string[] = [];
    /** The roster the page last read, and each phone stopped here since none had it stopped. */
    let read: Held = { isStopped: false, revoked: new Set() };
    const asked = new Map<string, "waiting" | "doubted">();
    /** The late roster's phone and what it holds, while nothing was done or read since. */
    let late: { readonly device: string; readonly held: Held; isNewest: boolean }[] = [];
    const held = (): Held => ({ isStopped, revoked: new Set(revoked) });
    const reads = (now: Held) => {
      read = now;
      for (const each of late) each.isNewest = false;
      for (const device of [...asked.keys()]) {
        if (now.isStopped && now.revoked.has(device)) asked.delete(device);
        else asked.set(device, "doubted");
      }
    };

    for (let step = 0; step < 10; step += 1) {
      const roll = next();
      const phone = PHONES[next() < 0.5 ? 0 : 1];
      if (phone === undefined) throw new Error("no phone");
      const revoke = copy.revokeLabel(phone.name, IMRAN.name);
      isOwnRead = next() < 0.4;
      if (roll < 0.55 && button(revoke) !== undefined) {
        const [chance, other] = [next(), next()];
        answers = chance < 0.3 ? "now" : chance < 0.7 ? "late" : "never";
        // Sign-in allowed again elsewhere, and the phone perhaps signed in on again.
        meanwhile = () => {
          if (other < 0.5) isStopped = false;
          if (other < 0.25) revoked.delete(phone.device_id);
        };
        await press(revoke);
        await press(copy.confirm);
        if (answers === "late") await passes(READ_WAITS_MS);
        for (const each of late) each.isNewest = false;
        asked.set(phone.device_id, answers === "late" ? "waiting" : "doubted");
        if (answers === "now") reads(held());
        if (answers === "late") late.push({ device: phone.device_id, held: held(), isNewest: true });
        // The page's own read is the stop's while that is still out.
        if (isOwnRead && answers !== "late") reads(held());
        steps.push(`stop ${phone.name}, roster ${answers}, own ${String(isOwnRead)}, other ${other.toFixed(2)}`);
      } else if (roll < 0.7 && button(copy.allow) !== undefined) {
        await press(copy.allow);
        asked.clear();
        for (const each of late) each.isNewest = false;
        read = { ...read, isStopped: false };
        if (isOwnRead) reads(held());
        steps.push(`allow, own ${String(isOwnRead)}`);
      } else if (waiting.length > 0) {
        const isAnswered = next() < 0.5;
        for (const each of waiting.splice(0)) each(isAnswered);
        await passes(600);
        for (const each of late) {
          if (isAnswered && each.isNewest) reads(each.held);
          else if (asked.get(each.device) === "waiting") asked.set(each.device, "doubted");
        }
        late = [];
        steps.push(`the late rosters come, answered ${String(isAnswered)}`);
      }
      // The page's own read, once a write settles.
      await passes(1500);
      for (const { device_id, name } of PHONES) {
        const row = [...page.querySelectorAll("li")].find((each) => each.textContent.includes(name));
        const where = `seed ${String(seed)}: ${steps.join("; ")}: ${name}`;
        const isDoubted = asked.get(device_id) === "doubted";
        const isRevoked = read.revoked.has(device_id) || asked.get(device_id) === "waiting";
        expect(row?.textContent.includes(copy.errors.unconfirmed), where).toBe(isDoubted);
        expect(row?.textContent.includes(copy.revoked("22 Sep 2027")), where).toBe(isRevoked);
        expect(button(copy.revokeLabel(name, IMRAN.name)) !== undefined, where).toBe(isDoubted || !isRevoked);
      }
      expect(document.querySelector("dialog"), steps.join("; ")).toBeNull();
    }
  },
);
