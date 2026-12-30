// What the client is doing with the hair patch asked of them (./FitApprovalPanel.tsx), one thing at a time: typing a
// code, putting it on, taking it off, paying, or being asked whether it goes back. Home may be read again under any of
// them, so two things are read from the approval drawn, whatever order the answers come in: no code is typed over one
// already on, and a refusal is not said once Home shows the thing done.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { during } from "@maneman/web-kit/mid-act";
import { useEffect, useRef, useState } from "react";
import { api, type VisitSummary } from "../api.ts";
import { codeRefusal, loadCheckout, pay, type Paid } from "../booking/index.ts";
import { live } from "../content.ts";
import { usage } from "../lib/usage.ts";
import { useSession } from "../session.ts";

export type Approval = NonNullable<VisitSummary["fit_approval"]>;
export type Answered = "paid" | "free" | "sent";

const copy = live.fitApproval;
const READ_EVERY_MS = 3_000;
const READS = 20;

/** Home read every 3 seconds, for a minute, while a payment Checkout took waits for Razorpay's word. */
function useReadWhilePaying(paying: boolean): void {
  const { refresh } = useSession();
  const readAgain = useRef(refresh);
  readAgain.current = refresh;
  useEffect(() => {
    if (!paying) return;
    let reads = 0;
    const timer = window.setInterval(() => {
      reads += 1;
      readAgain.current();
      if (reads === READS) window.clearInterval(timer);
    }, READ_EVERY_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [paying]);
}

/** The approval drawn: as a code call just left it, until Home is read again and the approval read takes over. */
function useShown(approval: Approval) {
  const [changed, setChanged] = useState<{ readonly over: Approval; readonly to: Approval } | null>(null);
  const read = useRef(approval);
  read.current = approval;
  const show = (change: (now: Approval) => Approval) => {
    setChanged((was) => {
      const over = read.current;
      return { over, to: change(was?.over === over ? was.to : over) };
    });
  };
  return [changed?.over === approval ? changed.to : approval, show] as const;
}

/** Checkout on the hair system's order: paid, failed, or closed by the client. */
async function throughCheckout(checkout: Parameters<typeof pay>[0]): Promise<Paid> {
  const ready = await loadCheckout().then(
    () => true,
    () => false,
  );
  if (!ready) return "failed";
  return pay(checkout, null).catch(() => "failed" as const);
}

/** Approves, through Checkout where there is anything to pay: null once answered or closed, or why it did not go through. */
async function askAndPay(visitId: string, onAnswered: (answered: Answered) => void): Promise<string | null> {
  const answer = await api.payForFit(visitId);
  if (!answer.ok) return copy.failed;
  if (answer.body.kind === "pay") {
    const outcome = await throughCheckout(answer.body.checkout);
    if (outcome !== "paid") return outcome === "failed" ? copy.failed : null;
  }
  usage({ name: "fit_approved" });
  onAnswered(answer.body.kind === "pay" ? "paid" : answer.body.kind);
  return null;
}

type Doing = "nothing" | "typing" | "applying" | "removing" | "paying" | "asking";

interface Standing {
  readonly doing: Doing;
  /** Why the last press came to nothing: said in the sheet while a code is typed, else over the pay button. */
  readonly refused: string | null;
  /** The code on the approval last drawn. */
  readonly code: string | null;
}

/** `standing` over the approval now drawn: the code on it changed, or its price gone, what was said of it goes. */
function settled(standing: Standing, { code, price }: Approval): Standing {
  const { doing, refused } = standing;
  const closes = doing === "typing" && (code !== null || price === null);
  const isOver = code !== standing.code || (price === null && refused !== null);
  if (!isOver && !closes) return standing;
  return { code, refused: null, doing: closes ? "nothing" : doing };
}

export function useFitAnswers(visitId: string, approval: Approval) {
  const { refresh } = useSession();
  const [, once] = useOneAtATime();
  const [shown, show] = useShown(approval);
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [kept, setStanding] = useState<Standing>({ doing: "nothing", refused: null, code: shown.code });
  const standing = settled(kept, shown);
  if (standing !== kept) setStanding(standing);
  useReadWhilePaying(answered === "paid");

  const turnTo = (doing: Doing, refused: string | null = null) => {
    setStanding((now) => ({ ...now, doing, refused }));
  };
  /** From nothing under way alone, so of two taps in one moment the first is the one that counts. */
  const begin = (doing: Doing) => () => {
    setStanding((now) => (now.doing === "nothing" ? { ...now, doing, refused: null } : now));
  };

  const apply = (code: string) =>
    once(async () => {
      turnTo("applying");
      const answer = await api.enterFitCode(visitId, code);
      if (answer.ok) {
        show(() => answer.body);
        turnTo("nothing");
      } else {
        turnTo("typing", codeRefusal(answer.code));
      }
      refresh();
    });

  const remove = () =>
    once(async () => {
      turnTo("removing");
      const answer = await api.removeFitCode(visitId);
      // Not found: there was no code on it to take off.
      if (answer.ok || answer.status === 404) {
        show((now) => ({ ...now, code: null, price: now.list_price ?? now.price, parts: now.list_parts }));
        turnTo("nothing");
      } else {
        const refused = codeRefusal(answer.code);
        setStanding((now) => ({ ...now, doing: "nothing", refused: now.code === null ? null : refused }));
      }
      refresh();
    });

  const approve = () =>
    once(async () => {
      turnTo("paying");
      turnTo("nothing", await during("paying", () => askAndPay(visitId, setAnswered)));
      refresh();
    });

  /** Refused, the visit may have moved on: Home says how it stands. */
  const notThisOne = async () => {
    const answer = await api.fitNotThisOne(visitId);
    if (answer.ok) setAnswered("sent");
    refresh();
    return answer.ok ? null : copy.failed;
  };

  return {
    ...{ shown, answered, doing: standing.doing, refused: standing.refused },
    ...{ apply, remove, approve, notThisOne },
    addCode: begin("typing"),
    ask: begin("asking"),
    /** The sheet or the question closed, with nothing sent. */
    leave: () => {
      setStanding((now) =>
        ["typing", "asking"].includes(now.doing) ? { ...now, doing: "nothing", refused: null } : now,
      );
    },
    /** Something else typed: what was refused no longer stands there. */
    retype: () => {
      setStanding((now) => (now.doing === "typing" ? { ...now, refused: null } : now));
    },
  };
}
