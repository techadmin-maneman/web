import { useCallback, useEffect, useState } from "preact/hooks";
import { fetchOpenWindows, type OpenWindows } from "../../lib/api.ts";
import { withoutRefused, type OpenDays, type Slot } from "../../lib/open-windows.ts";
import { focusInSight, type FormRef } from "../useInvalidFocus.ts";

type Plan = OpenWindows["plan"];

/** The id of the line that says nothing is open. */
export const NONE_OPEN = "none-open";

/**
 * The days and starts open for the plan chosen, as the API last answered for it; null until it has, and `failed` once
 * it could not. `refresh` asks again past the browser's cache: after a failure, or once booking has found a start
 * taken, shutting the start booking was refused at, which the next answer, planned on the estimate of the drives,
 * would offer again. `paysInApp`: the one visit's fit is paid for in the client's app before it starts
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).
 */
export function useOpenWindows(pincode: string, plan: Plan) {
  const [answers, setAnswers] = useState<Partial<Record<Plan, OpenDays>>>({});
  const [failures, setFailures] = useState<Partial<Record<Plan, boolean>>>({});
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  // As production takes it, until the API answers.
  const [paysInApp, setPaysInApp] = useState(true);

  const load = useCallback(
    async (fresh: boolean) => {
      setFailures((known) => ({ ...known, [plan]: false }));
      const answer = await fetchOpenWindows(pincode, plan, fresh);
      setFailures((known) => ({ ...known, [plan]: !answer.ok }));
      if (!answer.ok) return;
      const { body } = answer;
      setAnswers((known) => ({ ...known, [body.plan]: body.days }));
      setPaysInApp(body.pays_in_app);
    },
    [pincode, plan],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const days = withoutRefused(answers[plan] ?? null, refused);
  return {
    days,
    /** The days could not be had, and nothing is asking for them now. */
    failed: days === null && failures[plan] === true,
    paysInApp,
    refresh: (refusedAt: string | null = null) => {
      if (refusedAt !== null) setRefused((was) => new Set([...was, refusedAt]));
      return load(true);
    },
  };
}

/**
 * Nothing is booked at a time the visitor was never shown: `start` is the one chosen, once they have been, and null
 * until then. Going on without it waits for the times instead, asked for again where they could not be had: `waiting`
 * until they come, or cannot. Once they have, the start chosen is focused, or, with none open, the line that says so.
 * `toTimes` goes to where the form shows its times; null while it does.
 */
export function useTimesFirst(
  visit: { readonly open: ReturnType<typeof useOpenWindows>; readonly slot: Slot },
  plan: Plan,
  form: FormRef,
  toTimes: ((focus: "time") => void) | null,
): { readonly start: string | null; readonly waiting: boolean; readonly wait: () => void } {
  const { open } = visit;
  const chosen = visit.slot.start;
  // The plan whose times are waited for: another plan chosen meanwhile ends the wait.
  const [waitedFor, setWaitedFor] = useState<Plan | null>(null);
  const loading = open.days === null && !open.failed;
  const waiting = waitedFor === plan && loading;
  const shown = toTimes === null;
  const [seen, setSeen] = useState<string | null>(null);

  useEffect(() => {
    if (shown) setSeen(chosen);
  }, [shown, chosen]);

  useEffect(() => {
    if (waitedFor === null || waiting || !shown) return;
    setWaitedFor(null);
    if (waitedFor !== plan || open.failed) return;
    const found = form.current?.querySelector<HTMLElement>(`input[name="start"]:checked, #${NONE_OPEN}`) ?? null;
    if (found !== null) focusInSight(found);
  }, [waitedFor, waiting, shown, plan, open.failed, form]);

  return {
    start: shown || seen === chosen ? chosen : null,
    waiting,
    wait: () => {
      // A second tap, which would go back a second step.
      if (waitedFor === plan) return;
      setWaitedFor(plan);
      if (open.failed) void open.refresh();
      toTimes?.("time");
    },
  };
}
