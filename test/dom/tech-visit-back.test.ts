// The way back through a visit (apps/tech/src/steps/useStep.ts, usePages.ts; packages/ui/router.tsx): the arrow, All
// steps and the browser's Back, from the pages of a step and from the step after it. A step already finished is passed
// over, the plan is never missed, and what was half done is let go only once its step is on the phone.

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
  progress: { steps_done: [], outcome: null, started_at: null },
  sent_back: [],
} as unknown as Job;

const phone = vi.hoisted(() => ({
  events: [] as unknown[],
  forgotten: [] as string[],
  isFull: false,
  tell: (): void => undefined,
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
  queue: (kind: string) => {
    if (phone.isFull) return Promise.reject(new Error("full"));
    phone.events = [...phone.events, { job_id: ID, kind, state: "waiting" }];
    return Promise.resolve();
  },
}));
vi.mock("../../apps/tech/src/store/jobs.ts", () => ({ keepClosed: () => Promise.resolve() }));
vi.mock("../../apps/tech/src/steps/drafts.ts", () => ({
  forgetDraft: (key: string) => {
    phone.forgotten.push(key);
    return Promise.resolve();
  },
}));

let host: HTMLElement;
let root: Root;
let press: { next: () => void; before: () => void; finish: () => Promise<void>; plan: () => void };
const seen: string[] = [];

function Step({ step }: { step: "checklist" | "consumables" }) {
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
