// What a screen of the technician app shows of a day and a card (apps/tech/src/lib/useDay.ts): what the app last knew of
// them stands where neither the API nor the phone's store answers (apps/tech/src/store/last-known.ts).

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDay, useJob, useNames } from "../../apps/tech/src/lib/useDay.ts";
import { clearing, wipe } from "../../apps/tech/src/store/db.ts";
import { isStoreSilent } from "../../apps/tech/src/store/failing.ts";
import { keepDay, keptDaySettled } from "../../apps/tech/src/store/jobs.ts";
import { card, JOB_ID, jobsToday, NOTHING_DONE, todayInIndia } from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";

const TODAY = todayInIndia();
const NAME = card(TODAY, NOTHING_DONE).client?.name ?? "";

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await wipe();
});

/** The API's day and card, the card no longer theirs, or no signal. */
function api(says: "both" | "no such card" | "no signal"): void {
  const reply = (url: string) => {
    if (says === "no signal") return Promise.reject(new TypeError("Failed to fetch"));
    if (url.includes("/jobs?")) {
      return Response.json({ date: TODAY, jobs: jobsToday(TODAY), settled: false, sent_back: [] });
    }
    const error = { code: "not_found", request_id: "r", fields: [] };
    if (says === "no such card") return Response.json({ error }, { status: 404 });
    return Response.json(card(TODAY, NOTHING_DONE));
  };
  vi.stubGlobal("fetch", contractChecked("tech", reply));
}

/** Time for the API and the phone's store to answer, and for the page to hear. */
async function turns(): Promise<void> {
  for (let turn = 0; turn < 40; turn += 1) await answered();
}

/** The phone's store refuses every read from here; what it was asked for by key. */
function storeRefuses() {
  const refused = () => {
    throw new DOMException("the store is gone", "UnknownError");
  };
  vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementation(refused);
  return vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(refused).mock.calls;
}

const useAll = (read: number) => ({ day: useDay(TODAY, read)[0], job: useJob(JOB_ID, read)[0], names: useNames(read) });

/** What the screen shows of them, wherever it was read. */
const shownBy = ({ day, job, names }: ReturnType<typeof useAll>) => ({
  jobs: day.state === "loaded" ? [day.value, day.settled] : day,
  card: job.state === "loaded" ? job.value : job,
  client: names.get(JOB_ID),
});

describe("a day and a card, where neither the API nor the phone's store answers", () => {
  it("stay as they were on the screen they are on, and on one opened since", async () => {
    api("both");
    const hook = renderHook(useAll, 1);
    await turns();
    hook.rerender(2);
    await turns();
    const shown = shownBy(hook.current());
    expect(shown).toMatchObject({ jobs: [jobsToday(TODAY), false], card: { id: JOB_ID }, client: NAME });

    api("no signal");
    const asked = storeRefuses();
    hook.rerender(3);
    await turns();
    expect(shownBy(hook.current())).toEqual(shown);
    hook.unmount();

    // At once: the phone is known to have stopped, so nothing waits on it.
    const before = asked.length;
    const opened = renderHook(useAll, 1);
    await turns();
    expect(shownBy(opened.current())).toEqual(shown);
    expect(asked.length).toBe(before);
    opened.unmount();

    vi.restoreAllMocks();
    await keepDay(TODAY, jobsToday(TODAY), true);
    await turns();
    expect(isStoreSilent()).toBe(false);
    expect(await keptDaySettled(TODAY)).toBe(true);
  });

  it("are shown to nobody else once the phone is cleared", async () => {
    api("both");
    const hook = renderHook(useAll, 1);
    await turns();
    hook.unmount();
    clearing();
    api("no signal");
    storeRefuses();
    const next = renderHook(useAll, 1);
    await turns();
    expect(shownBy(next.current())).toMatchObject({ jobs: { state: "failed" }, card: { state: "failed" } });
    expect(next.current().names.size).toBe(0);
    next.unmount();
  });

  it("are said not to have loaded where the app never had them", async () => {
    api("no signal");
    storeRefuses();
    const hook = renderHook(useAll, 1);
    await turns();
    expect(hook.current().day).toMatchObject({ state: "failed", gone: false });
    expect(hook.current().job).toMatchObject({ state: "failed", gone: false });
    hook.unmount();
  });

  it("is no card the API says is another technician's", async () => {
    api("both");
    const hook = renderHook(useAll, 1);
    await turns();
    expect(hook.current().job.state).toBe("loaded");
    api("no such card");
    hook.rerender(2);
    await turns();
    expect(hook.current().job).toMatchObject({ state: "failed", gone: true });
    hook.unmount();
  });
});
