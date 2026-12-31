// A demo's advance on the client's fit, at its close (docs/decisions/0432-an-advance-on-the-fit.md): a section after Fit
// today that reads as the Payment link's does (./ClosedParts.tsx), and a light sheet with the figures, then one
// question, as Change to a service asks (./ServiceInstead.tsx). The amount is the server's; nothing is sent with the ask.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { Card } from "@maneman/ui/Card";
import { SectionHead } from "@maneman/ui/SectionHead";
import { Sheet } from "@maneman/ui/Sheet";
import { classes } from "@maneman/ui/classes";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { api, type Job } from "../api.ts";
import { closeOut } from "../content.ts";
import { afterFailure, NONE_FAILED } from "../lib/link-outcome.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { useSession } from "../session.ts";
import { Refused, useCame } from "./Refused.tsx";
import sheetLook from "./cannot-service.module.css";
import shared from "./steps.module.css";
import styles from "./close-out.module.css";

const copy = closeOut.advance;

type Advance = NonNullable<Job["advance"]>;
/** Where the advance stands: as the card says, or as sending found; "held" is one open or paid that this page missed. */
type Standing = Advance["state"] | "held";

/** The figures the sheet shows, all there only where one can be sent. */
interface Offer {
  readonly hairSystem: string;
  readonly price: number;
  readonly share: number;
  readonly amount: number;
  readonly hours: number;
}

const offerOf = (advance: Advance): Offer | null =>
  advance.hair_system === null ||
  advance.price === null ||
  advance.share_percent === null ||
  advance.amount === null ||
  advance.hours === null
    ? null
    : {
        hairSystem: advance.hair_system,
        price: advance.price,
        share: advance.share_percent,
        amount: advance.amount,
        hours: advance.hours,
      };

/** The advance's light sheet, as Change to a service's: the figures, one line, and the one action. */
function AdvanceSheet(props: { offer: Offer; onSend: () => void; onClose: () => void }) {
  const { offer } = props;
  const { noNetwork } = useSession();
  return (
    <Sheet
      title={copy.sheet.title}
      closeLabel={copy.sheet.close}
      foot={
        <Button variant="primary" size="action" disabled={noNetwork} onClick={props.onSend}>
          {copy.sheet.send}
        </Button>
      }
      onClose={props.onClose}
    >
      <div className={sheetLook.panel}>
        <DescriptionList>
          <Fact term={copy.sheet.system} details={offer.hairSystem} />
          <Fact term={copy.sheet.advance} details={copy.sheet.amount(rupees(offer.amount), offer.share)} />
          <Fact term={copy.sheet.balance} details={copy.sheet.balanceBy(rupees(offer.price - offer.amount))} />
          <Fact term={copy.sheet.link} details={copy.sheet.openFor(offer.hours)} />
        </DescriptionList>
        <p className={classes(typeLook("secondary", sheetLook.body), sheetLook.accepts)}>{copy.sheet.refundable}</p>
      </div>
    </Sheet>
  );
}

/** The state's words, or why none can be sent, in the Payment link's colours; none for one this build does not know. */
const lineOf = (standing: Standing): string | undefined => {
  if (standing === "paid") return closeOut.payment.paid;
  if (standing === "sent") return closeOut.payment.notPaid;
  if (standing === "closed") return closeOut.payment.closed;
  if (standing === "held") return copy.said.open;
  if (standing === "not_sent") return copy.notSent;
  return copy[standing];
};

/** The sheet, then its one question, as Change to a service asks. */
function AdvanceAsk(props: {
  step: "offer" | "sure";
  offer: Offer;
  who: string;
  onStep: (step: "offer" | "sure" | null) => void;
  onSend: () => Promise<null>;
}) {
  const { offer, onStep } = props;
  const { noNetwork } = useSession();
  return props.step === "offer" ? (
    <AdvanceSheet
      offer={offer}
      onSend={() => {
        onStep("sure");
      }}
      onClose={() => {
        onStep(null);
      }}
    />
  ) : (
    <ConfirmSheet
      act="advance.send"
      title={copy.sure.title(props.who, rupees(offer.amount))}
      yes={copy.sheet.send}
      sending={closeOut.payment.sending}
      no={copy.sure.no}
      ready={!noNetwork}
      onYes={props.onSend}
      onNo={() => {
        onStep(null);
      }}
    />
  );
}

const buttonOf: Partial<Record<Standing, string>> = {
  not_sent: copy.send,
  closed: copy.sendNew,
  sent: closeOut.payment.resend,
};

/** The advance's two calls, each asked once at a time, and what they came to. */
function useAdvance(job: Job, advance: Advance) {
  const [card, setCard] = useState(advance);
  const [standing, setStanding] = useState<Standing>(advance.state);
  const [step, setStep] = useState<"offer" | "sure" | null>(null);
  const came = useCame();
  /** What sending found, which the state's line shows: heard, and not shown twice. */
  const [heard, setHeard] = useState<string | null>(null);
  const [sends, setSends] = useState(NONE_FAILED);
  const [busy, once] = useOneAtATime();
  const failed = (code: string, requestId: string | null) => {
    setSends((was) => afterFailure(was, code));
    const words = (copy.failed as Partial<Record<string, string>>)[code];
    came.failed({ words: words ?? copy.failed.unknown, requestId });
  };
  const pressed = () => {
    came.begin();
    setHeard(null);
  };
  const send = async () => {
    await once(async () => {
      pressed();
      const answer = await api.sendAdvance(job.id);
      setStep(null);
      if (!answer.ok) {
        failed(answer.code, answer.requestId);
        return;
      }
      const { outcome } = answer.body;
      const found = outcome === "open" ? "held" : outcome;
      const words = lineOf(found);
      if (words === undefined) {
        failed("unknown", null);
        return;
      }
      setSends(NONE_FAILED);
      setStanding(found);
      if (outcome === "sent") came.went(copy.said.sent);
      else setHeard(words);
    });
    // What came of it is said on the page, a refusal too: a link that may have gone is not sent again from here.
    return null;
  };
  // A link that closed is read again, for the figures a new one would ask for today; an open one has none of them.
  const readAgain = async () => {
    const read = await api.job(job.id);
    const fresh = read.ok ? read.body.advance : null;
    setStanding(fresh?.state ?? "closed");
    if (fresh !== null) setCard(fresh);
  };
  const resend = () =>
    once(async () => {
      pressed();
      const answer = await api.resendAdvance(job.id);
      if (!answer.ok) {
        failed(answer.code, answer.requestId);
        return;
      }
      const outcome: string = answer.body.outcome;
      if (outcome !== "resent" && outcome !== "not_open") {
        failed("unknown", null);
        return;
      }
      setSends(NONE_FAILED);
      came.went(copy.said[outcome]);
      if (outcome === "not_open") await readAgain();
    });
  return { offer: offerOf(card), standing, step, setStep, problem: came.problem, heard, sends, busy, send, resend };
}

export function AdvanceLink({ job, advance, who }: { job: Job; advance: Advance; who: string }) {
  const { offer, standing, step, setStep, problem, heard, sends, busy, send, resend } = useAdvance(job, advance);
  const { noNetwork } = useSession();
  // Texting an open link again needs none of the figures; sending one does.
  const button = standing === "sent" || offer !== null ? buttonOf[standing] : undefined;
  const paid = standing === "paid";
  // One never sent before that may have gone just now claims neither.
  const known = standing === "not_sent" && sends.unsure ? null : lineOf(standing);
  const state = standing === "sent" && sends.notSent ? copy.notSent : known;
  const blocked = standing === "no_system" || standing === "unpriced";
  // Why none can be sent is a sentence, and breaks as one.
  const whole = blocked || standing === "held" ? undefined : shared.whole;
  return (
    <Card as="section" labelledBy="closed-advance">
      <SectionHead id="closed-advance" title={copy.title} stands="plain" />
      <div className={styles.linkLine}>
        <span className={typeLook("secondary", classes(strong, whole, paid ? styles.paid : styles.notPaid))}>
          {state}
        </span>
        {button !== undefined && !blocked && (
          <Button
            variant="secondary"
            size="control"
            busy={busy && step === null}
            busyLabel={closeOut.payment.sending}
            disabled={noNetwork}
            onClick={() => {
              if (standing === "sent") void resend();
              else setStep("offer");
            }}
          >
            {button}
          </Button>
        )}
      </div>
      <VisuallyHidden as="p" role="status">
        {heard}
      </VisuallyHidden>
      <Refused problem={problem} />
      {offer !== null && step !== null && (
        <AdvanceAsk step={step} offer={offer} who={who} onStep={setStep} onSend={send} />
      )}
    </Card>
  );
}
