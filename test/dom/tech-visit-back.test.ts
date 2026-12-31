// The way back through a visit (apps/tech/src/steps/useStep.ts, usePages.ts; packages/ui/router.tsx): the arrow, All
// steps and the browser's Back, from the pages of a step and from the step after it. A step already finished is passed
// over, the plan is never missed, and what was half done is let go only once its step is on the phone. At the end, the
// same in random orders of what a person may do, each beside a list of the entries the history should then hold.

import { atSheetEntry, enterSheet } from "../../packages/ui/sheetHistory.ts";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { follow, go, openStep, planPath, routeOf, stepPath, usePath } from "../../apps/tech/src/route.ts";
import { usePages } from "../../apps/tech/src/steps/usePages.ts";
import { useStep } from "../../apps/tech/src/steps/useStep.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";

const ID = "33333333-3333-4333-8333-333333333331";
const JOB = `/jobs/${ID}`;
const PLAN = planPath(ID);
const USED = stepPath(ID, "consumables");
const CARD = {
  id: ID,
  starts_at: "2026-11-12T04:30:00.000Z",
  steps: ["checklist", "consumables", "outcome"],
  consumables: [],
  progress: { steps_done: [], outcome: null, started_at: null },
  sent_back: [],
} as unknown as Job;

const phone = vi.hoisted(() => ({
  events: [] as unknown[],
  forgotten: [] as string[],
  isFull: false,
  tell: (): void => undefined,
  keep: (kind: string): Promise<void> => {
    if (phone.isFull) return Promise.reject(new Error("full"));
    phone.events = [...phone.events, { job_id: "33333333-3333-4333-8333-333333333331", kind, state: "waiting" }];
    return Promise.resolve();
  },
}));

vi.mock("../../apps/tech/src/lib/useDay.ts", () => ({
  useJob: () => [{ state: "loaded", value: CARD }, () => undefined],
}));
vi.mock("../../apps/tech/src/lib/useOutbox.ts", async () => {
  const { useState } = await import("react");
  return {
    signatureOf: () => "",
    useOutbox: () => {
      const [, draw] = useState(0);
      phone.tell = () => {
        draw((times) => times + 1);
      };
      return { read: true, events: phone.events as Queued[], frames: [], lost: false };
    },
  };
});
vi.mock("../../apps/tech/src/store/outbox.ts", () => ({
  correct: () => Promise.resolve(),
  putRightOn: (event: Queued) => event.kind,
  replay: () => Promise.resolve(),
  queue: phone.keep,
}));
vi.mock("../../apps/tech/src/store/deliver-counts.ts", () => ({ giveCounts: () => phone.keep("consumables") }));
vi.mock("../../apps/tech/src/store/jobs.ts", () => ({ keepClosed: () => Promise.resolve() }));
vi.mock("../../apps/tech/src/steps/drafts.ts", () => ({
  forgetDraft: (key: string) => {
    phone.forgotten.push(key);
    return Promise.resolve();
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let press: { next: () => void; before: () => void; finish: () => Promise<void>; plan: () => void };
const seen: string[] = [];

function Step({ step }: { step: "checklist" | "consumables" | "outcome" }) {
  const { loaded, finish, back } = useStep(ID, step);
  const { page, next, before } = usePages(0, step === "checklist" ? 2 : 0);
  press = { next, before, finish: () => finish({ done: [] }), plan: back };
  if (loaded.state !== "loaded") return "loading";
  const shown = `${step} ${String(page + 1)}`;
  if (seen.at(-1) !== shown) seen.push(shown);
  return shown;
}

function App(): ReactNode {
  const path = usePath();
  const route = routeOf(path);
  if (route.page !== "step") return path;
  return createElement(Step, { key: path, step: route.step as "checklist" });
}

/** A press, and the browser's moment to step back. */
const after = (change: () => unknown) =>
  act(async () => {
    await change();
    await new Promise((resolve) => {
      setTimeout(resolve, 40);
    });
  });
const phoneBack = () => {
  window.history.back();
};

beforeEach(async () => {
  phone.events = [];
  phone.forgotten = [];
  phone.isFull = false;
  seen.length = 0;
  window.history.pushState(null, "", "/");
  host = document.createElement("div");
  root = createRoot(host);
  await after(() => {
    root.render(createElement(App));
  });
  await after(() => {
    go(JOB);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
});

async function throughTheTasks(): Promise<void> {
  await after(() => {
    openStep(ID, "checklist");
  });
  await after(() => {
    press.next();
  });
  await after(() => {
    press.next();
  });
  expect(host.textContent).toBe("checklist 3");
}

it("goes back page by page, then to the plan, then to the job", async () => {
  await throughTheTasks();
  await after(phoneBack);
  expect(host.textContent).toBe("checklist 2");
  await after(() => {
    press.before();
  });
  expect(host.textContent).toBe("checklist 1");
  await after(phoneBack);
  expect(host.textContent).toBe(PLAN);
  await after(phoneBack);
  expect(host.textContent).toBe(JOB);
});

it("passes over a finished step, by Back and by Forward", async () => {
  await throughTheTasks();
  await after(() => press.finish());
  expect(host.textContent).toBe("consumables 1");
  seen.length = 0;
  await after(phoneBack);
  expect(host.textContent).toBe(PLAN);
  await after(() => {
    window.history.forward();
  });
  expect(host.textContent).toBe(PLAN);
  await after(phoneBack);
  expect(host.textContent).toBe(JOB);
  expect(seen).toEqual([]);
});

it("reaches the plan from the step after one of three pages, sent back or not", async () => {
  await throughTheTasks();
  await after(() => press.finish());
  phone.events = [{ job_id: ID, kind: "checklist", state: "refused" }];
  await after(() => {
    press.plan();
  });
  expect(host.textContent).toBe(PLAN);
  await after(phoneBack);
  expect(host.textContent).toBe(JOB);
});

it("opens a finished step from the plan page by page, as any other", async () => {
  phone.events = [{ job_id: ID, kind: "checklist", state: "waiting" }];
  await throughTheTasks();
  await after(phoneBack);
  expect(host.textContent).toBe("checklist 2");
});

it("never leaves the visit by two quick presses as a finished step is passed over", async () => {
  await throughTheTasks();
  await after(() => press.finish());
  await after(() => {
    phoneBack();
    phoneBack();
  });
  expect([PLAN, JOB]).toContain(host.textContent);
});

it("lets go of what was half done only once the step is on the phone", async () => {
  await throughTheTasks();
  phone.isFull = true;
  await after(() => press.finish().catch(() => undefined));
  expect(host.textContent).toBe("checklist 3");
  expect(phone.forgotten).toEqual([]);
  phone.isFull = false;
  await after(() => press.finish());
  expect(phone.forgotten).toEqual(["checklist_draft"]);
});

it("puts the next step in place of the one before it, the plan beneath both", async () => {
  await after(() => {
    openStep(ID, "checklist");
  });
  await after(() => {
    follow(USED);
  });
  expect(window.location.pathname).toBe(USED);
  expect(window.history.state).toMatchObject({ from: PLAN });
  await after(phoneBack);
  expect(host.textContent).toBe(PLAN);
});

const SEEDS = 40;
const PRESSES = 30;
/** Pressed more often than the rest, as a visit is: else few walks finish a step. */
const OFTEN: Readonly<Record<string, number>> = { next: 6, finishes: 6, "phone's Back": 2, "phone's Forward": 2 };

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

type StepName = "checklist" | "consumables" | "outcome";
const STEPS: readonly StepName[] = ["checklist", "consumables", "outcome"];
const LAST_PAGE: Readonly<Record<StepName, number>> = { checklist: 2, consumables: 0, outcome: 0 };

/** One entry of the history: the job, the plan, or a step's page; or a sheet's, over the page beneath it. */
interface Entry {
  readonly on: "job" | "plan" | StepName;
  readonly page: number;
  readonly isSheet: boolean;
}

const entryOf = (on: Entry["on"], page = 0): Entry => ({ on, page, isSheet: false });

const aTurn = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve);
      }),
  );

/** A person at the visit, with the entries the history should hold and the one that should be shown. */
function person(pick: <T>(of: readonly T[]) => T) {
  let entries: Entry[] = [entryOf("job")];
  let at = 0;
  let sheet: (() => void) | null = null;
  const finished = new Set<StepName>();
  const here = () => entries[at] ?? entryOf("job");
  const isStep = (on: Entry["on"]): on is StepName => on !== "job" && on !== "plan";
  const push = (entry: Entry) => {
    entries = [...entries.slice(0, at + 1), entry];
    at += 1;
  };
  const put = (entry: Entry) => {
    entries[at] = entry;
  };
  /** A page opened from here: over it, or in the place of a closed sheet's entry. */
  const open = (entry: Entry) => {
    if (here().isSheet) put(entry);
    else push(entry);
  };
  const toPlan = () => {
    at = entries.findLastIndex((entry, index) => index < at && entry.on === "plan" && !entry.isSheet);
  };
  const offClosedSheet = () => {
    if (here().isSheet) at -= 1;
  };
  /** The browser's own move: a finished step reached from another page gives way to the plan. */
  const stepTo = (to: number) => {
    const from = here().on;
    at = to;
    const { on } = here();
    if (on !== from && isStep(on) && finished.has(on)) toPlan();
  };
  const closeSheet = () => {
    if (sheet === null) return;
    sheet();
    sheet = null;
    at -= 1;
  };
  const underWay = () => STEPS.find((step) => !finished.has(step)) ?? "outcome";
  /** What may be pressed where the person is; with a sheet open, the sheet alone. */
  const presses = (): Readonly<Record<string, () => unknown>> => {
    const { on, page } = here();
    if (sheet !== null)
      return {
        "sheet closes": closeSheet,
        "phone's Back": () => {
          sheet = null;
          at -= 1;
          phoneBack();
        },
      };
    return {
      "sheet opens": () => {
        if (!here().isSheet) push({ ...here(), isSheet: true });
        // Back off it takes it from the page, which lets its entry go.
        const leave = enterSheet(() => {
          leave();
        });
        sheet = leave;
      },
      ...(at > 0 && {
        "phone's Back": () => {
          stepTo(at - 1);
          phoneBack();
        },
      }),
      ...(at < entries.length - 1 && {
        "phone's Forward": () => {
          stepTo(at + 1);
          window.history.forward();
        },
      }),
      ...(finished.size > 0 && {
        "sent back": () => {
          const step = pick([...finished]);
          finished.delete(step);
          phone.events = (phone.events as Queued[]).filter((event) => event.kind !== step);
          phone.tell();
        },
      }),
      ...(on === "job" && {
        "opens a step": () => {
          open(entryOf("plan"));
          push(entryOf(underWay()));
          openStep(ID, underWay());
        },
      }),
      ...(on === "plan" && {
        "opens a row": () => {
          const step = pick([...finished, underWay()]);
          open(entryOf(step));
          go(stepPath(ID, step));
        },
      }),
      ...(isStep(on) && {
        "All steps": () => {
          offClosedSheet();
          toPlan();
          press.plan();
        },
      }),
      ...(isStep(on) &&
        page > 0 && {
          arrow: () => {
            offClosedSheet();
            // Off a sheet left by the step before, the press has only taken its entry out.
            if (here().on === on) at -= 1;
            press.before();
          },
        }),
      ...(isStep(on) &&
        page < LAST_PAGE[on] && {
          next: () => {
            offClosedSheet();
            push(entryOf(on, page + 1));
            press.next();
          },
        }),
      ...(isStep(on) &&
        on !== "outcome" &&
        page === LAST_PAGE[on] && {
          finishes: () => {
            finished.add(on);
            const after = STEPS.slice(STEPS.indexOf(on) + 1);
            put(entryOf(after.find((step) => !finished.has(step)) ?? "outcome"));
            return press.finish();
          },
        }),
    };
  };
  const words = () => {
    const { on, page } = here();
    if (on === "job") return JOB;
    return on === "plan" ? PLAN : `${on} ${String(page + 1)}`;
  };
  return { presses, words, finished, isAtSheet: () => here().isSheet, isAtJob: () => at === 0, closeSheet };
}

it("leads where a person came from, never to a finished step, whatever was pressed before", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const next = numbers(seed);
    const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)] as T;
    const them = person(pick);
    const done: string[] = [];
    phone.events = [];
    await after(() => {
      window.history.pushState(null, "", JOB);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    const isThere = async () => {
      const said = `seed ${String(seed)}: ${done.join(", ")}`;
      const shown = () => [host.textContent, atSheetEntry()];
      const wanted = [them.words(), them.isAtSheet()];
      // The browser steps back a turn later, and a finished step is passed over a turn after that.
      await aTurn();
      await aTurn();
      await vi.waitFor(
        async () => {
          await aTurn();
          expect(shown(), said).toEqual(wanted);
        },
        { interval: 1, timeout: 2000 },
      );
    };
    const does = async (name: string, by: () => unknown) => {
      const before = them.words();
      const were = new Set<string>(them.finished);
      done.push(name);
      seen.length = 0;
      await act(async () => {
        await by();
      });
      await isThere();
      const passing = seen.filter((page) => page !== before && page !== them.words());
      expect(
        passing.filter((page) => were.has(page.split(" ")[0] ?? "")),
        done.join(", "),
      ).toEqual([]);
    };
    for (let count = 0; count < PRESSES; count += 1) {
      const open = them.presses();
      const name = pick(Object.keys(open).flatMap((each) => Array<string>(OFTEN[each] ?? 1).fill(each)));
      await does(name, open[name] as () => unknown);
    }
    // From wherever that left them, Back alone reaches the job.
    while (!them.isAtJob()) await does("phone's Back", them.presses()["phone's Back"] as () => unknown);
    expect(host.textContent).toBe(JOB);
    await act(() => {
      them.closeSheet();
      return Promise.resolve();
    });
  }
}, 60_000);
