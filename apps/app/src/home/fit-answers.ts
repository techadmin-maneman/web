// What the client is doing with the hair patch asked of them (./FitApprovalPanel.tsx), one thing at a time: typing a
// code, putting it on, taking it off, paying, or being asked whether it goes back. Home is read again under any of them,
// and may be older than the last press, so it proves only one thing: that what was asked for is there. Why a press came
// to nothing stays until the next press, unsaid while the approval drawn has the very thing asked for.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { during } from "@maneman/web-kit/mid-act";
import { normalisedCode } from "@rules/policy/discount-codes.ts";
import { useEffect, useRef, useState } from "react";
import { api, forgetHome, type VisitSummary } from "../api.ts";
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
async function askAndPay(
  visitId: string,
  onAnswered: (answered: Answered) => void,
  refresh: () => void,
): Promise<string | null> {
  const answer = await api.payForFit(visitId);
  if (!answer.ok) {
    refresh();
    return copy.failed;
  }
  if (answer.body.kind === "pay") {
    const outcome = await throughCheckout(answer.body.checkout);
    if (outcome !== "paid") return outcome === "failed" ? copy.failed : null;
  }
  await forgetHome();
  refresh();
  usage({ name: "fit_approved" });
  onAnswered(answer.body.kind === "pay" ? "paid" : answer.body.kind);
  return null;
}

type Doing = "nothing" | "typing" | "applying" | "removing" | "paying" | "asking";

/** Why a press came to nothing, and the code it would have left on the approval: null for one taken off. */
interface Refused {
  readonly words: string;
  /** Left out for a payment, which no approval still asked for can show as made. */
  readonly leaves?: string | null;
}

interface Standing {
  readonly doing: Doing;
  /** Said in the sheet while a code is typed, else over the pay button. */
  readonly refused: Refused | null;
}

const NOTHING: Standing = { doing: "nothing", refused: null };

/** Whether the approval drawn has what was asked for after all: only its answer was lost. */
const isThere = (refused: Refused, { code }: Approval): boolean => refused.leaves === code;

/** `standing` over the approval now drawn: the sheet closes once its own code is on, and with the price all of it goes. */
function settled(standing: Standing, approval: Approval): Standing {
  const { doing, refused } = standing;
  const isTyping = doing === "typing";
  if (approval.price === null && (isTyping || refused !== null)) {
    return { doing: isTyping ? "nothing" : doing, refused: null };
  }
  return isTyping && refused !== null && isThere(refused, approval) ? { doing: "nothing", refused } : standing;
}

export function useFitAnswers(visitId: string, approval: Approval) {
  const { refresh } = useSession();
  const [, once] = useOneAtATime();
  const [shown, show] = useShown(approval);
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [kept, setStanding] = useState(NOTHING);
  const standing = settled(kept, shown);
  if (standing !== kept) setStanding(standing);
  const { refused } = standing;
  useReadWhilePaying(answered === "paid");

  const turnTo = (doing: Doing, why: Refused | null = null) => {
    setStanding({ doing, refused: why });
  };
  /** From nothing under way alone, so of two taps in one moment the first is the one that counts. */
  const begin = (doing: Doing) => () => {
    setStanding((now) => (now.doing === "nothing" ? { doing, refused: null } : now));
  };

  const apply = (code: string) =>
    once(async () => {
      turnTo("applying");
      const answer = await api.enterFitCode(visitId, code);
      if (answer.ok) {
        show(() => answer.body);
        turnTo("nothing");
      } else {
        turnTo("typing", { words: codeRefusal(answer.code), leaves: normalisedCode(code) });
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
        turnTo("nothing", { words: codeRefusal(answer.code), leaves: null });
      }
      refresh();
    });

  const approve = () =>
    once(async () => {
      turnTo("paying");
      const words = await during("paying", () => askAndPay(visitId, setAnswered, refresh));
      turnTo("nothing", words === null ? null : { words });
    });

  /** Refused, the visit may have moved on: Home says how it stands. */
  const notThisOne = async () => {
    const answer = await api.fitNotThisOne(visitId);
    if (answer.ok) setAnswered("sent");
    refresh();
    return answer.ok ? null : copy.failed;
  };

  return {
    ...{ shown, answered, doing: standing.doing },
    refused: refused === null || isThere(refused, shown) ? null : refused.words,
    ...{ apply, remove, approve, notThisOne },
    addCode: begin("typing"),
    ask: begin("asking"),
    /** The sheet or the question closed, with nothing sent. */
    leave: () => {
      setStanding((now) => (["typing", "asking"].includes(now.doing) ? NOTHING : now));
    },
    /** Something else typed: what was refused no longer stands there. */
    retype: () => {
      setStanding((now) => (now.doing === "typing" ? { ...now, refused: null } : now));
    },
  };
}
