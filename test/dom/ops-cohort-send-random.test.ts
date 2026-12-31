// A cohort's message sent (apps/ops/src/cohorts/CohortSend.tsx) by chance, the same for each seed: answered, failed part
// way, its answer lost, or lost on its way there; the count after it had or not; a colleague sending it meanwhile; and
// pressed again. The API here does a write once a key and writes to nobody twice, as the real one does. Everyone in it
// is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CohortSend, type CohortMessage } from "../../apps/ops/src/cohorts/CohortSend.tsx";
import { cohortsApi } from "../../apps/ops/src/cohorts/cohorts-api.ts";
import type { WhomChosen } from "../../apps/ops/src/cohorts/Whom.tsx";
import { cohorts } from "../../apps/ops/src/content/cohorts.ts";
import { useOneAtATime } from "../../packages/ui/useOneAtATime.ts";
import { review } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const copy = cohorts.send;
const PARTS = ["not_contacted", "contacted"] as const;

/** How a press of Send goes. */
const WAYS = ["answered", "failed part way", "answer lost", "never arrived"] as const;

interface Someone {
  status: (typeof PARTS)[number];
  readonly onWhatsApp: boolean;
  /** How many times they were written to. */
  had: number;
}

/** The API's side: the people, and what each key was answered with. */
let people: Someone[];
let byKey: Map<string, object>;
let goes: (typeof WAYS)[number];
let isCountLost: boolean;

const isIn = (whom: string, { status }: Someone) => whom === "both" || whom === status;
const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r-1" } }, { status });

function counted() {
  const partOf = (status: Someone["status"]) => {
    const these = people.filter((each) => each.status === status);
    const reached = these.filter(({ onWhatsApp }) => onWhatsApp);
    const had = reached.filter((each) => each.had > 0).length;
    return {
      members: these.length,
      sending: reached.length - had,
      to_call: these.length - reached.length,
      had_it: had,
    };
  };
  return { not_contacted: partOf("not_contacted"), contacted: partOf("contacted"), sent: false };
}

/** Writes to those it may reach, or to the first so many of them: whom it went to, by where they stood. */
function write(whom: string, most = Infinity) {
  const before = counted();
  const these = people.filter((each) => isIn(whom, each) && each.onWhatsApp && each.had === 0).slice(0, most);
  const went = (status: Someone["status"]) => these.filter((each) => each.status === status).length;
  const answer = {
    not_contacted: { ...before.not_contacted, sending: went("not_contacted") },
    contacted: { ...before.contacted, sending: went("contacted") },
    sent: true,
  };
  for (const each of these) Object.assign(each, { had: each.had + 1, status: "contacted" });
  return { answer, went: these.length };
}

function answerTo(_url: string, init: RequestInit): Promise<Response> | Response {
  const asked = JSON.parse(init.body as string) as { confirm: boolean; whom: string };
  if (!asked.confirm) return isCountLost ? lost() : Response.json(counted());
  if (goes === "never arrived") return lost();
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  let answer = byKey.get(key);
  if (answer === undefined) {
    if (goes === "failed part way") {
      write(asked.whom, 2);
      return refusal("internal_error", 500);
    }
    const written = write(asked.whom);
    if (written.went === 0) return goes === "answer lost" ? lost() : refusal("nobody_to_send", 409);
    answer = written.answer;
    byKey.set(key, answer);
  }
  return goes === "answer lost" ? lost() : Response.json(answer);
}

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

let page: HTMLDivElement;
let root: Root;
let said: string[];
const isSent = () => said.length > 0;

function Check({ message }: { message: CohortMessage<"cohort_app_v1"> }) {
  const sending = useOneAtATime();
  return createElement(CohortSend<"cohort_app_v1">, {
    ...{ message, sending, asked: ASKED },
    onSent: (words) => {
      said.push(words);
    },
    onBack: () => undefined,
  });
}
const ASKED = { way: "send", whom: "both", among: undefined, by: "", fromRow: false } as const;

const sendButton = () =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.includes(review.send));
const choice = (whom: WhomChosen) => {
  const words = whom === "both" ? cohorts.whom.both : cohorts.statuses[whom];
  return [...document.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].find((each) =>
    each.textContent.startsWith(words),
  );
};
const press = (button: HTMLButtonElement | undefined) =>
  act(async () => {
    button?.click();
    await answered();
    await answered();
  });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.stubGlobal("fetch", contractChecked("ops", answerTo));
  byKey = new Map();
  isCountLost = false;
  said = [];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const seen = new Set<string>();

it.each(Array.from({ length: 60 }, (_, nth) => nth + 1))("counts and sends to each once, seed %i", async (seed) => {
  const next = numbers(seed);
  people = Array.from({ length: 4 + Math.floor(next() * 6) }, () => ({
    status: next() < 0.6 ? ("not_contacted" as const) : ("contacted" as const),
    ...{ onWhatsApp: next() < 0.8, had: 0 },
  }));
  const message: CohortMessage<"cohort_app_v1"> = {
    templates: ["cohort_app_v1"],
    question: "Send it?",
    send: (template, asked) => cohortsApi.send(seed, { from: "", to: "" }, template, asked),
  };
  await act(async () => {
    root.render(createElement(Check, { message }));
    await answered();
  });
  /** What a person there was last told: the counts, whom it is for, and why the last press failed. */
  let told = counted();
  let whom: WhomChosen = "both";
  let failed: keyof typeof copy.errors | null = null;
  const steps: string[] = [];
  for (let step = 0; step < 10 && !isSent(); step += 1) {
    const chance = next();
    const other = (["not_contacted", "contacted", "both"] as const)[Math.floor(next() * 3)] ?? "both";
    if (chance < 0.25) {
      const isOpen = choice(other)?.disabled === false;
      steps.push(`chose ${other}`);
      await press(choice(other));
      if (isOpen) [whom, failed] = [other, null];
    } else if (chance < 0.35) {
      steps.push("a colleague sent it");
      write("both");
    } else {
      goes = WAYS[Math.floor(next() * WAYS.length)] ?? "answered";
      isCountLost = next() < 0.4;
      const isOpen = sendButton()?.disabled === false;
      const had = people.map((each) => each.had);
      steps.push(`sent to ${whom}, ${goes}, count ${isCountLost ? "lost" : "had"}`);
      await press(sendButton());
      if (isOpen) {
        seen.add(`${goes}, count ${isCountLost ? "lost" : "had"}`);
        const isNobody = goes === "answered" && !isSent();
        if (isNobody) expect(people.map((each) => each.had)).toEqual(had);
        if (!isSent()) failed = isNobody ? "nobody_to_send" : "unconfirmed";
        if (!isSent() && !isCountLost) told = counted();
      }
      isCountLost = false;
    }
    const where = `seed ${String(seed)}: ${steps.join("; ")}`;
    expect(Math.max(...people.map((each) => each.had)), where).toBeLessThanOrEqual(1);
    if (isSent()) {
      const went = [...byKey.values()].map((each) => {
        const { not_contacted: first, contacted: rest } = each as ReturnType<typeof counted>;
        return copy.done(first.sending + rest.sending);
      });
      expect(said, where).toHaveLength(1);
      expect(went, where).toContain(said[0]);
      break;
    }
    const chosen = PARTS.filter((part) => whom === "both" || whom === part).map((part) => told[part]);
    const sum = (of: "sending" | "members" | "to_call") => chosen.reduce((all, part) => all + part[of], 0);
    expect(page.textContent, where).toContain(copy.reach(sum("sending"), sum("members"), sum("to_call")));
    expect(sendButton()?.disabled, where).toBe(sum("sending") === 0);
    for (const code of ["unconfirmed", "nobody_to_send"] as const)
      expect(page.textContent.includes(copy.errors[code]), `${where}: says ${code}`).toBe(failed === code);
  }
});

it("met every way a press can go, its count had and lost", () => {
  const ways = WAYS.flatMap((way) => [`${way}, count had`, `${way}, count lost`]);
  expect([...seen].sort()).toEqual(ways.sort());
});
