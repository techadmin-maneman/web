// What a screen of the technician app shows of a day and a card (apps/tech/src/lib/useDay.ts): what the app last knew of
// them stands where neither the API nor the phone's store answers (apps/tech/src/store/last-known.ts), and an answer
// asked for before a write of the job's landed never stands after it.

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDay, useJob, useNames } from "../../apps/tech/src/lib/useDay.ts";
import { clearing, wipe } from "../../apps/tech/src/store/db.ts";
import { isStoreSilent } from "../../apps/tech/src/store/failing.ts";
import { keepDay, keptDaySettled, keptJob, keptStates } from "../../apps/tech/src/store/jobs.ts";
import { queue, replay } from "../../apps/tech/src/store/outbox.ts";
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
      const jobs = jobsToday(TODAY).filter(({ id }) => says === "both" || id !== JOB_ID);
      return Response.json({ date: TODAY, jobs, settled: false, sent_back: [] });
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
    expect(shownBy(hook.current())).toMatchObject(shown);
    hook.unmount();

    // At once: the phone is known to have stopped, so nothing waits on it.
    const before = asked.length;
    const opened = renderHook(useAll, 1);
    await turns();
    expect(shownBy(opened.current())).toMatchObject(shown);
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

    // Nor from the phone's copy, on this page or one opened since, until the API gives it again.
    api("no signal");
    hook.rerender(3);
    await turns();
    expect(await keptJob(JOB_ID)).toBeNull();
    expect(hook.current().job).toMatchObject({ state: "failed", gone: true });
    hook.unmount();
    const opened = renderHook(useAll, 1);
    await turns();
    expect(opened.current().job).toMatchObject({ state: "failed", gone: true });
    api("both");
    opened.rerender(2);
    await turns();
    expect(opened.current().job).toMatchObject({ state: "loaded", fromPhone: false });
    api("no signal");
    opened.rerender(3);
    await turns();
    expect(opened.current().job).toMatchObject({ state: "loaded", fromPhone: true });
    opened.unmount();
  });
});

describe("a day and a card asked for before a close landed, and answered after", () => {
  const START = "2030-09-19T04:05:00.000Z";
  const CLOSED = { started_at: START, outcome: "done" as const };
  const OTHER = jobsToday(TODAY)[1]?.id ?? "";

  /** The API: a close lands at once, and each list and card is answered when told, as it stood when asked for. */
  function slowApi() {
    const closed = new Set<string>();
    const out: (() => void)[] = [];
    const reply = (url: string, init: RequestInit) => {
      const id = /jobs\/([^/?]+)/.exec(url)?.[1] ?? JOB_ID;
      if (init.method === "POST") {
        closed.add(id);
        const progress = { ...NOTHING_DONE, ...CLOSED };
        const written = { write_state: "written", fsm_write_state: "written" };
        return Response.json({ event_id: "e", replayed: false, ...written, progress }, { status: 202 });
      }
      const at = closed.has(JOB_ID) ? CLOSED : undefined;
      const body = url.includes("/jobs?")
        ? { date: TODAY, jobs: jobsToday(TODAY, "service", at), settled: true, sent_back: [] }
        : card(TODAY, { ...NOTHING_DONE, ...at });
      return new Promise<Response>((resolve) => {
        out.push(() => {
          resolve(Response.json(body));
        });
      });
    };
    vi.stubGlobal("fetch", contractChecked("tech", reply));
    return {
      /** Answers every read out. */
      answer: async () => {
        for (const each of out.splice(0)) each();
        await turns();
      },
      out: () => out.length,
    };
  }

  const close = async (jobId: string) => {
    await queue("outcome", jobId, { outcome: "done" }, START);
    await replay();
    await turns();
  };

  it("are asked for again, and the older answer is neither shown nor kept", async () => {
    const slow = slowApi();
    const hook = renderHook(useAll, 1);
    await turns();
    expect(slow.out()).toBe(2);
    await close(JOB_ID);
    await slow.answer();
    expect(hook.current().job.state).toBe("loading");
    expect(await keptJob(JOB_ID)).toBeNull();
    await slow.answer();

    const { day, job } = hook.current();
    expect(job).toMatchObject({ state: "loaded", value: { progress: CLOSED } });
    expect(day).toMatchObject({ state: "loaded", value: [{ id: JOB_ID, progress: CLOSED }, {}, {}] });
    expect((await keptJob(JOB_ID))?.progress.outcome).toBe("done");
    expect((await keptStates()).get(JOB_ID)?.outcome).toBe("done");
    hook.unmount();
  });

  it("are not shared with the read the landing asks for", async () => {
    const slow = slowApi();
    const hook = renderHook(useAll, 1);
    await turns();
    await close(JOB_ID);
    hook.rerender(2);
    await turns();
    expect(slow.out()).toBe(4);
    hook.unmount();
    await slow.answer();
    await slow.answer();
  });

  it("are asked for once where it was another job's close", async () => {
    const slow = slowApi();
    const hook = renderHook((read: number) => useJob(JOB_ID, read)[0], 1);
    await turns();
    await close(OTHER);
    await slow.answer();
    expect(hook.current()).toMatchObject({ state: "loaded", value: { id: JOB_ID } });
    expect(slow.out()).toBe(0);
    hook.unmount();
  });
});
