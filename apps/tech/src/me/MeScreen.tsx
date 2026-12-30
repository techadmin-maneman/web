// Me (docs/prompts/tech-redesign.md, "Me"), in the new look: the technician's own pages, what waits to send, the way to
// ops, and signing out, which lives here alone, each in a card of its own. Signing out wipes the phone, so with work
// unsent it asks first, and says how many uploads it would lose. With no signal the session stays open and nothing is
// wiped, and it says so (../session.ts). Who they are, their quality and this month's incentives head it
// (./Standing.tsx). Guides, language and alerts come with their screens.

import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { say } from "@maneman/ui/say";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Sheet } from "@maneman/ui/Sheet";
import { useLoad } from "@maneman/ui/useLoad";
import { SectionHead } from "@maneman/ui/SectionHead";
import { formatMobileField } from "@maneman/web-kit/mobile";
import { useId, useState } from "react";
import { api } from "../api.ts";
import { AlertsRow } from "../alerts/index.ts";
import { LanguageRow } from "./LanguageRow.tsx";
import { guides, leaving as leavingCopy, me as copy, signIn } from "../content.ts";
import { ReachOps } from "../frame/ReachOps.tsx";
import { SyncLabel, useUnsent } from "../frame/SyncLabel.tsx";
import { useOutbox } from "../lib/useOutbox.ts";
import { useScreen } from "../lib/useScreen.ts";
import { useSession } from "../session.ts";
import { Incentives, Quality } from "./Standing.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./me.module.css";

/** Pending uploads' count: in the error's colour where the API stopped some, else quiet. */
const pendingTone = (stopped: number): "error" | "muted" => (stopped > 0 ? "error" : "muted");

/** Where a sign-out has got to: asking, or waiting on the API. */
type Leaving = "asking" | "going" | null;

/**
 * The question before signing out, as the prototype asks it, with how many uploads would be lost; Cancel keeps them, and
 * they send themselves once there is signal. Where the phone could not be read and nothing
 * was known to wait, that anything still on it would be lost.
 */
function SignOutSheet(props: {
  readonly unsent: number;
  readonly lost: boolean;
  readonly onLeave: () => void;
  readonly onStay: () => void;
}) {
  const none = props.lost ? copy.sheet.unknown : undefined;
  return (
    <ConfirmSheet
      act="sign-out"
      tone="danger"
      title={copy.sheet.title}
      body={props.unsent > 0 ? copy.sheet.lost(props.unsent) : none}
      yes={copy.signOut}
      no={copy.sheet.cancel}
      onYes={props.onLeave}
      onNo={props.onStay}
    />
  );
}

/** Ops in the technician's city, as the prototype's Contact sheet: Call, filled, beside WhatsApp. */
function ContactSheet({ city, onClose }: { readonly city: string | null; readonly onClose: () => void }) {
  return (
    <Sheet
      title={city === null ? copy.contact : copy.contactTitle(city)}
      closeLabel={copy.closeContact}
      foot={<ReachOps named />}
      onClose={onClose}
    ></Sheet>
  );
}

/** Leave's line: how many asks ops have still to answer, once read; nothing while none are. */
function useWithOps(): number {
  const [loaded] = useLoad(api.leave);
  return loaded.state === "loaded" ? loaded.value.requests.filter((ask) => ask.state === "asked").length : 0;
}

/** The Account list: each of the technician's pages, what waits to send, and the way to ops. */
function Account({ onContact }: { readonly onContact: () => void }) {
  const { lost } = useOutbox();
  const { unsent, stopped } = useUnsent();
  const withOps = useWithOps();
  const none = lost ? null : copy.nothingPending;
  const pending = unsent > 0 ? String(unsent) : none;
  const titleId = useId();
  return (
    <Card as="section" labelledBy={titleId}>
      <SectionHead stands="plain" id={titleId} title={copy.account} />
      <ListRows label={copy.account}>
        <ListRow title={guides.title} to="/guides" />
        <ListRow title={copy.leave} end={withOps > 0 ? copy.withOps(withOps) : undefined} to="/leave" />
        <ListRow title={copy.payslips} to="/payslips" />
        <LanguageRow />
        <AlertsRow />
        <ListRow title={copy.pending} to="/waiting" end={pending ?? undefined} endTone={pendingTone(stopped)} />
        <ListRow title={copy.contact} onClick={onContact} />
      </ListRows>
    </Card>
  );
}

export function MeScreen() {
  const { me, signOut } = useSession();
  const waiting = useOutbox();
  // Not read yet, or not to be read, or holding what is not counted: a photo at the door, a write sent too early.
  const lost = waiting.lost || !waiting.read || waiting.events.length + waiting.frames.length > 0;
  const { unsent } = useUnsent();
  const [leaving, setLeaving] = useState<Leaving>(null);
  const [contact, setContact] = useState(false);
  const heading = useScreen(copy.title);

  async function leave(): Promise<void> {
    setLeaving("going");
    const went = await signOut();
    if (went === "signed-out") return;
    setLeaving(null);
    say({ words: went === "not-known" ? signIn.errors.unknown : leavingCopy.stayed, tone: "failed" });
  }

  return (
    <main className={styles.screen}>
      <header className={styles.head}>
        <h1 className={typeLook("page", styles.title)} ref={heading} tabIndex={-1}>
          {copy.title}
        </h1>
        <SyncLabel wraps />
      </header>
      <p className={typeLook("section", styles.name)}>{me.name}</p>
      <p className={typeLook("secondary", styles.who)}>
        {copy.who(me.grade, me.city, me.mobile === null ? null : `+91 ${formatMobileField(me.mobile)}`)}
      </p>
      <div className={styles.cards}>
        <Quality />
        <Incentives />
        <Account
          onContact={() => {
            setContact(true);
          }}
        />
        <Button
          variant="secondary"
          tone="danger"
          size="action"
          busy={leaving === "going"}
          onClick={() => {
            if (unsent > 0 || lost) setLeaving("asking");
            else void leave();
          }}
        >
          {copy.signOut}
        </Button>
      </div>

      {contact && (
        <ContactSheet
          city={me.city}
          onClose={() => {
            setContact(false);
          }}
        />
      )}
      {leaving === "asking" && (
        <SignOutSheet
          unsent={unsent}
          lost={lost}
          onStay={() => {
            setLeaving(null);
          }}
          onLeave={() => void leave()}
        />
      )}
    </main>
  );
}
