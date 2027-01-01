// A report, and what is added to it, sent in any order with answers taken, lost and refused (apps/app/src/issues/
// file-report.ts, sent-once.ts): what a client means once is filed once, and is called done only where it is there.
// One whose answer was lost may still land, until the log is next read. Some are pressed while the one before is on its
// way, as from a page left and opened again, or while the form that filed the report still sends its photographs.

import { beforeEach, expect, it, vi } from "vitest";
import type { Issue } from "../../apps/app/src/api.ts";
import { fileReport } from "../../apps/app/src/issues/file-report.ts";
import { addOnce, inTurn, underWay } from "../../apps/app/src/issues/sent-once.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { seeded } from "./seeded.ts";

const calls = vi.hoisted(() => ({ problems: vi.fn(), reportProblem: vi.fn(), problemPhoto: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: vi.fn() }));

const LOST = { ok: false, status: 0, code: "offline", fields: [] } as const;
const REFUSED = { ok: false, status: 429, code: "rate_limited", fields: [] } as const;
const SEEDS = Array.from({ length: 400 }, (_, seed) => seed);
const WAYS = ["taken", "taken", "kept", "late", "never", "refused"] as const;

/** One thing a client means to file, however often it is pressed. */
interface Meant {
  readonly thing: string | Blob;
  readonly meant: number;
}

beforeEach(somebodyIn);

it.each(SEEDS)("files each update and photograph meant once, once: seed %i", async (seed) => {
  const take = seeded(seed);
  const reference = `MM-ISS-${String(7000 + seed)}`;
  const things = ["Any news?", "It is worse", new Blob(["front"]), new Blob(["crown"])] as const;
  /** What the API holds: each thing, and which meaning of it was filed. */
  const filed: Meant[] = [];
  /** Sent with no answer: one that may still land, and the one not known to be done. */
  const open: { late: Meant | null; unsettled: Meant | null } = { late: null, unsettled: null };
  const nowThere = () =>
    ({
      reference,
      photos: filed.filter(({ thing }) => typeof thing !== "string").length,
      events: filed.flatMap(({ thing }) => (typeof thing === "string" ? [{ kind: "you", text: thing }] : [])),
    }) as unknown as Issue;
  let shown = nowThere();
  calls.problems.mockImplementation(() => {
    if (take(["read", "read", "read", "not read"]) === "not read") return Promise.resolve(LOST);
    // Read, the log has all that is still to land, or it never lands.
    open.late = null;
    return Promise.resolve({ ok: true, body: { issues: [nowThere()] } });
  });

  let meanings = 0;
  const pressed = async (press: number) => {
    if (open.late !== null && take([true, false])) {
      filed.push(open.late);
      open.late = null;
    }
    const { unsettled } = open;
    const thing: string | Blob = take<string | Blob>(
      unsettled === null ? things : [unsettled.thing, unsettled.thing, ...things],
    );
    const mine: Meant = unsettled?.thing === thing ? unsettled : { thing, meant: ++meanings };
    const way = take(WAYS);
    const send = vi.fn(async () => {
      await Promise.resolve();
      if (way === "refused") return Promise.resolve(REFUSED);
      if (way === "taken" || way === "kept") filed.push(mine);
      if (way === "late") open.late = mine;
      return Promise.resolve(way === "taken" ? ({ ok: true } as const) : LOST);
    });
    const { came } = await addOnce({ shown, reference }, thing, send);
    const isSent = send.mock.calls.length > 0;
    const times = filed.filter(({ meant }) => meant === mine.meant).length;
    expect(times, `press ${String(press)}, ${way}: filed`).toBeLessThanOrEqual(1);
    if (came === "done") expect(times, `press ${String(press)}, ${way}: done`).toBe(1);
    if (came === "done" || (isSent && way === "refused")) open.unsettled = null;
    else if (isSent || unsettled === null) open.unsettled = mine;
    if (take([true, false])) shown = nowThere();
  };
  let before = Promise.resolve();
  const withIt = take([0, 0, 1, 2, 3]);
  if (withIt > 0) {
    calls.reportProblem.mockResolvedValue({ ok: true, body: { reference } });
    calls.problemPhoto.mockImplementation(async (_: string, thing: Blob) => {
      await Promise.resolve();
      const way = take(WAYS);
      if (way === "refused") return REFUSED;
      const mine = { thing, meant: ++meanings };
      if (way === "taken" || way === "kept") filed.push(mine);
      if (way === "late") open.late = mine;
      return way === "taken" ? { ok: true } : LOST;
    });
    const photos = Array.from({ length: withIt }, (_, at) => new Blob([`with it, ${String(at)}`]));
    before = fileReport({ about: "itching", visit: null, text: String(seed) }, photos).then((sent) => {
      const there = filed.filter(({ thing }) => photos.some((photo) => photo === thing)).length;
      if (sent.is === "filed" && sent.photosLost === 0) expect(there).toBe(withIt);
    });
    while (underWay(reference) === null) await Promise.resolve();
  }
  for (let press = 0; press < 14; press += 1) {
    const mine = inTurn(reference, () => pressed(press));
    if (take([true, true, false])) await Promise.all([before, mine]);
    else before = Promise.all([before, mine]).then(() => undefined);
  }
  await before;
});

it.each(SEEDS)("files each report meant once, once, for the one who sent it: seed %i", async (seed) => {
  const take = seeded(seed);
  /** What the API has filed, by the key it came under: who sent it, and which meaning of its words. */
  const filed = new Map<string, string>();
  let person = 0;
  const meanings = new Map<string, number>();
  for (let press = 0; press < 12; press += 1) {
    if (take([true, false, false, false])) {
      await somebodyIn();
      person += 1;
    }
    const text = `${take(["It lifts", "It itches"])} (${String(seed)})`;
    const words = `${String(person)} ${text}`;
    const meant = `${words} ${String(meanings.get(words) ?? 0)}`;
    const way = take(["taken", "kept", "never", "refused"]);
    calls.reportProblem.mockImplementation((_report: object, key: string) => {
      const before = filed.get(key);
      // One key is one report's, whoever sends it: the API refuses it for another.
      expect(before ?? meant).toBe(meant);
      if (way === "refused") return Promise.resolve(REFUSED);
      if (way !== "never") filed.set(key, meant);
      return Promise.resolve(way === "taken" ? { ok: true, body: { reference: "MM-ISS-0042" } } : LOST);
    });
    const sent = await fileReport({ about: "itching", visit: null, text }, []);
    const times = [...filed.values()].filter((each) => each === meant).length;
    expect(times, `press ${String(press)}, ${way}`).toBeLessThanOrEqual(1);
    if (sent.is !== "filed") continue;
    expect(times).toBe(1);
    meanings.set(words, (meanings.get(words) ?? 0) + 1);
  }
});
