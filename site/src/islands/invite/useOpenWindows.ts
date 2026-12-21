import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { fetchOpenWindows, type OpenWindows } from "../../lib/api.ts";
import { withoutRefused, type OpenDays, type Slot } from "../../lib/open-windows.ts";
import { focusInSight, type FormRef } from "../useInvalidFocus.ts";
import { useLatest } from "../useLatest.ts";
import { keptLink } from "./history.ts";

type Plan = OpenWindows["plan"];
/**
 * What the days are asked for: a plan, or a service of their own patch with add-ons, by code, which takes longer and
 * costs more: "own_patch:dye,scalp_care".
 */
type Asked = Plan | `own_patch:${string}`;

/** The id of the line that says nothing is open. */
export const NONE_OPEN = "none-open";

/**
 * The days and starts open for the plan chosen, as the API last answered for it; null until it has, and `failed` once
 * it could not. `refresh` asks again past the browser's cache: after a failure, or once booking has found a start
 * taken, shutting the start booking was refused at, which the next answer, planned on the estimate of the drives,
 * would offer again. `paysInApp`: the one visit's fit is paid for in the client's app before it starts
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). `linkWaits`: back from Razorpay unpaid, the link this tab
 * was sent on to still takes payment, as the days last answered had it. `addOns`: the add-ons on offer with a service
 * of their own patch, as the days last answered had it, and `ticked` asks for the days of that service with those
 * (docs/decisions/0431-add-ons.md).
 */
export function useOpenWindows(pincode: string, plan: Plan, ticked: readonly string[] = []) {
  const codes = plan === "own_patch" ? ticked.join(",") : "";
  const asked: Asked = codes === "" ? plan : `own_patch:${codes}`;
  const [answers, setAnswers] = useState<Partial<Record<Asked, OpenDays>>>({});
  const [failures, setFailures] = useState<Partial<Record<Asked, boolean>>>({});
  const lastAsked = useRef<Partial<Record<Asked, symbol>>>({});
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  // As production takes it, until the API answers.
  const [paysInApp, setPaysInApp] = useState(true);
  const [linkWaits, setLinkWaits] = useState(false);
  const [addOns, setAddOns] = useState<OpenWindows["add_ons"]>([]);

  const load = useCallback(
    async (fresh: boolean) => {
      const asking = Symbol(asked);
      lastAsked.current[asked] = asking;
      setFailures((known) => ({ ...known, [asked]: false }));
      const hold = plan === "own_patch" ? keptLink() : null;
      const answer = await fetchOpenWindows(pincode, plan, {
        fresh,
        hold,
        addOns: codes === "" ? [] : codes.split(","),
      });
      if (!answer.ok) {
        // An earlier asking's failure says nothing of one still under way.
        if (lastAsked.current[asked] === asking) setFailures((known) => ({ ...known, [asked]: true }));
        return;
      }
      const { body } = answer;
      setAnswers((known) => ({ ...known, [asked]: body.days }));
      setPaysInApp(body.pays_in_app);
      if (body.plan === "own_patch") {
        setLinkWaits(body.link_waits);
        setAddOns(body.add_ons);
      }
    },
    [pincode, plan, asked, codes],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // The line sends them to WhatsApp, where they may pay: back on this tab, it is asked again.
  useEffect(() => {
    if (!linkWaits || plan !== "own_patch") return;
    const back = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
    };
  }, [linkWaits, plan, load]);

  const days = withoutRefused(answers[asked] ?? null, refused);
  return {
    days,
    /** The days could not be had, and nothing is asking for them now. */
    failed: days === null && failures[asked] === true,
    paysInApp,
    linkWaits,
    addOns,
    refresh: (refusedAt: string | null = null) => {
      if (refusedAt !== null) setRefused((was) => new Set([...was, refusedAt]));
      return load(true);
    },
  };
}

/**
 * How long the page takes to settle as the times come: the second of two taps on the button, which would land on
 * whatever is there now, is ignored; and, where the form goes back for them, the browser scrolls to where the visitor
 * left them.
 */
const SETTLE_MS = 600;

/**
 * Nothing is booked at a time the visitor was never shown: `start` is the one chosen, once they have been, and null
 * until then. Going on without it waits for the times instead, asked for again where they could not be had: `waiting`
 * until they come, or cannot. Once they have, the form goes to them, by `toTimes` where it shows them elsewhere (null
 * while it does not), and the start chosen is focused, or, with none open, the line that says so.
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
  const waiting = waitedFor === plan && open.days === null && !open.failed;
  const ended = waitedFor !== null && !waiting;
  const came = ended && waitedFor === plan && !open.failed;
  const shown = toTimes === null;
  const [seen, setSeen] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);
  const goToTimes = useLatest(toTimes);

  useEffect(() => {
    if (shown) setSeen(chosen);
  }, [shown, chosen]);

  // These two before the page is drawn, so no tap lands between the times and the settling.
  useLayoutEffect(() => {
    if (!came) return;
    setSettling(true);
    goToTimes.current?.("time");
  }, [came, shown, goToTimes]);

  useLayoutEffect(() => {
    if (!settling) return;
    const ignore = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    addEventListener("click", ignore, true);
    const timer = setTimeout(() => {
      setSettling(false);
    }, SETTLE_MS);
    return () => {
      removeEventListener("click", ignore, true);
      clearTimeout(timer);
    };
  }, [settling]);

  useEffect(() => {
    if (!ended || (came && (!shown || settling))) return;
    setWaitedFor(null);
    if (!came) return;
    const found = form.current?.querySelector<HTMLElement>(`input[name="start"]:checked, #${NONE_OPEN}`) ?? null;
    if (found !== null) focusInSight(found);
  }, [ended, came, shown, settling, form]);

  return {
    start: shown || seen === chosen ? chosen : null,
    waiting,
    wait: () => {
      setWaitedFor(plan);
      if (open.failed) void open.refresh();
    },
  };
}
