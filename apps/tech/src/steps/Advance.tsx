// A demo's advance on the client's fit, at its close (docs/decisions/0432-an-advance-on-the-fit.md): a section after Fit
// today that reads as the Payment link's does (./ClosedParts.tsx), and a light sheet with the figures, then one
// question, as Change to a service asks (./ServiceInstead.tsx). The amount is the server's; nothing is sent with the ask.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { endsLook, Fact } from "@maneman/ui/DescriptionList";
import { messageLook } from "@maneman/ui/InlineMessage";
import { SectionHead } from "@maneman/ui/SectionHead";
import { Sheet, SheetClose, SheetPanel } from "@maneman/ui/Sheet";
import { classes } from "@maneman/ui/classes";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { rupees } from "@maneman/web-kit/money";
import { useId, useState } from "react";
import { api, type Job } from "../api.ts";
import { closeOut } from "../content.ts";
import { afterFailure, NONE_FAILED } from "../lib/link-outcome.ts";
import { strong, typeLook } from "@maneman/ui/type";
import sheetLook from "./cannot-service.module.css";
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
function AdvanceSheet(props: { offer: Offer; busy: boolean; onSend: () => void; onClose: () => void }) {
  const titleId = useId();
  const { offer } = props;
  return (
    <Sheet labelledBy={titleId} rises={false} held={props.busy} onClose={props.onClose}>
      <SheetClose onClose={props.onClose}>{copy.sheet.close}</SheetClose>
      <SheetPanel className={sheetLook.panel}>
        <h2 className={typeLook("section", sheetLook.title)} id={titleId}>
          {copy.sheet.title}
        </h2>
        <dl className={classes(endsLook, sheetLook.facts)}>
          <Fact term={copy.sheet.system} details={offer.hairSystem} />
          <Fact term={copy.sheet.advance} details={copy.sheet.amount(rupees(offer.amount), offer.share)} />
          <Fact term={copy.sheet.balance} details={copy.sheet.balanceBy(rupees(offer.price - offer.amount))} />
          <Fact term={copy.sheet.link} details={copy.sheet.openFor(offer.hours)} />
        </dl>
        <p className={classes(typeLook("secondary", sheetLook.body), sheetLook.accepts)}>{copy.sheet.refundable}</p>
        <Button
          variant="primary"
          size="action"
          busy={props.busy}
          busyLabel={closeOut.payment.sending}
          onClick={props.onSend}
        >
          {copy.sheet.send}
        </Button>
      </SheetPanel>
    </Sheet>
  );
}

/** The state's words, or why none can be sent, in the Payment link's colours. */
const lineOf = (standing: Standing): string => {
  if (standing === "paid") return closeOut.payment.paid;
  if (standing === "sent") return closeOut.payment.notPaid;
  if (standing === "closed") return closeOut.payment.closed;
  if (standing === "held") return copy.said.open;
  if (standing === "not_sent") return copy.notSent;
  return copy[standing];
};

/**
 * Here before anything is said, so a screen reader hears each answer, the same words again included; words the state's
 * line already shows are heard and not shown twice.
 */
function SaidLine({
  said,
  shown,
  wrong,
}: {
  said: { readonly words: string; readonly time: number } | null;
  shown: string | null;
  wrong: boolean;
}) {
  const quiet = said !== null && said.words === shown;
  return (
    <p
      className={
        wrong ? messageLook({ tone: "error" }) : classes(typeLook("secondary", styles.said), quiet && styles.quiet)
      }
      role="status"
    >
      {said !== null &&
        (quiet ? (
          <VisuallyHidden key={said.time}>{said.words}</VisuallyHidden>
        ) : (
          <span key={said.time}>{said.words}</span>
        ))}
    </p>
  );
}

/** The sheet, then its one question, as Change to a service asks. */
function AdvanceAsk(props: {
  step: "offer" | "sure";
  offer: Offer;
  who: string;
  busy: boolean;
  onStep: (step: "offer" | "sure" | null) => void;
  onSend: () => void;
}) {
  const { offer, onStep } = props;
  return props.step === "offer" ? (
    <AdvanceSheet
      offer={offer}
      busy={props.busy}
      onSend={() => {
        onStep("sure");
      }}
      onClose={() => {
        onStep(null);
      }}
    />
  ) : (
    <ConfirmSheet
      onPaper
      safeLast
      quietYes
      title={copy.sure.title(props.who, rupees(offer.amount))}
      yes={copy.sheet.send}
      no={copy.sure.no}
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

export function AdvanceLink({ job, advance, who }: { job: Job; advance: Advance; who: string }) {
  const [card, setCard] = useState(advance);
  const [standing, setStanding] = useState<Standing>(advance.state);
  const [step, setStep] = useState<"offer" | "sure" | null>(null);
  const [said, setSaid] = useState<{ readonly words: string; readonly time: number } | null>(null);
  const [sends, setSends] = useState(NONE_FAILED);
  const [busy, once] = useOneAtATime();
  const offer = offerOf(card);
  const say = (words: string) => {
    setSaid((last) => ({ words, time: (last?.time ?? 0) + 1 }));
  };
  const failed = (code: string) => {
    setSends((was) => afterFailure(was, code));
    say((copy.failed as Partial<Record<string, string>>)[code] ?? copy.failed.unknown);
  };
  const send = () =>
    once(async () => {
      // Back to the sheet, its button saying it is sending, until the answer comes.
      setStep("offer");
      const answer = await api.sendAdvance(job.id);
      setStep(null);
      if (!answer.ok) {
        failed(answer.code);
        return;
      }
      setSends(NONE_FAILED);
      const { outcome } = answer.body;
      const standing = outcome === "open" ? "held" : outcome;
      setStanding(standing);
      say(outcome === "sent" ? copy.said.sent : lineOf(standing));
    });
  // A link that closed is read again, for the figures a new one would ask for today; an open one has none of them.
  const readAgain = async () => {
    const read = await api.job(job.id);
    const fresh = read.ok ? read.body.advance : null;
    setStanding(fresh?.state ?? "closed");
    if (fresh !== null) setCard(fresh);
  };
  const resend = () =>
    once(async () => {
      const answer = await api.resendAdvance(job.id);
      if (!answer.ok) {
        failed(answer.code);
        return;
      }
      setSends(NONE_FAILED);
      say(answer.body.outcome === "resent" ? copy.said.resent : copy.said.not_open);
      if (answer.body.outcome === "not_open") await readAgain();
    });
  // Texting an open link again needs none of the figures; sending one does.
  const button = standing === "sent" || offer !== null ? buttonOf[standing] : undefined;
  const paid = standing === "paid";
  // One never sent before that may have gone just now claims neither.
  const known = standing === "not_sent" && sends.unsure ? null : lineOf(standing);
  const state = standing === "sent" && sends.notSent ? copy.notSent : known;
  const blocked = standing === "no_system" || standing === "unpriced";
  return (
    <section className={styles.section} aria-labelledby="closed-advance">
      <SectionHead id="closed-advance" size="list" title={copy.title} />
      <div className={styles.linkLine}>
        <span className={typeLook("secondary", classes(strong, paid ? styles.paid : styles.notPaid))}>{state}</span>
        {button !== undefined && !blocked && (
          <Button
            variant="secondary"
            size="control"
            busy={busy && step === null}
            busyLabel={closeOut.payment.sending}
            onClick={() => {
              if (standing === "sent") void resend();
              else setStep("offer");
            }}
          >
            {button}
          </Button>
        )}
      </div>
      <SaidLine said={said} shown={state} wrong={sends.wrong} />
      {offer !== null && step !== null && (
        <AdvanceAsk step={step} offer={offer} who={who} busy={busy} onStep={setStep} onSend={() => void send()} />
      )}
    </section>
  );
}
