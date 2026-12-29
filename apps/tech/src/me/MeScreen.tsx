// Me (docs/prompts/tech-redesign.md, "Me"), in the new look: the technician's own pages, what waits to send, the way to
// ops, and signing out, which lives here alone, each a one-line row with what it holds at its end, as the prototype
// draws the Account list. Signing out wipes the phone, so with work unsent it asks first, and says how many uploads it
// would lose. With no signal the session stays open and nothing is wiped, and it says so (apps/tech/src/App.tsx). Who they
// are, their quality and this month's incentives head it (./Standing.tsx). Guides, language and alerts come with their
// screens.

import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Sheet } from "@maneman/ui/Sheet";
import { useLoad } from "@maneman/ui/useLoad";
import { SectionHead } from "@maneman/ui/SectionHead";
import { formatMobileField } from "@maneman/web-kit/mobile";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { AlertsRow } from "../alerts/index.ts";
import { LanguageRow } from "./LanguageRow.tsx";
import { guides, leaving as leavingCopy, me as copy } from "../content.ts";
import { RowEnd } from "../frame/RowEnd.tsx";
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

/** Where a sign-out has got to: asking, waiting on the API, or refused for want of signal. */
type Leaving = "asking" | "going" | "stayed" | null;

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

/** The Account list: each of the technician's pages, what waits to send, the way to ops, and signing out. */
function Account(props: { readonly onContact: () => void; readonly onSignOut: () => void }) {
  const { lost } = useOutbox();
  const { unsent, stopped } = useUnsent();
  const withOps = useWithOps();
  const none = lost ? null : copy.nothingPending;
  const pending = unsent > 0 ? String(unsent) : none;
  return (
    <ListRows className={styles.rows} label={copy.account}>
      <ListRow title={guides.title} to="/guides" />
      <ListRow
        title={copy.leave}
        end={withOps > 0 ? <RowEnd value={copy.withOps(withOps)} /> : undefined}
        to="/leave"
      />
      <ListRow title={copy.payslips} to="/payslips" />
      <LanguageRow />
      <AlertsRow />
      <ListRow
        title={copy.pending}
        to="/waiting"
        end={pending === null ? undefined : <RowEnd value={pending} />}
        endTone={pendingTone(stopped)}
      />
      <ListRow title={copy.contact} onClick={props.onContact} />
      <ListRow
        title={<span className={styles.signOut}>{copy.signOut}</span>}
        label={copy.signOut}
        onClick={props.onSignOut}
      />
    </ListRows>
  );
}

export function MeScreen() {
  const { me, offline, signOut } = useSession();
  const waiting = useOutbox();
  // Not read yet, or not to be read, or holding what is not counted: a photo at the door, a write sent too early.
  const lost = waiting.lost || !waiting.read || waiting.events.length + waiting.frames.length > 0;
  const { unsent } = useUnsent();
  const [leaving, setLeaving] = useState<Leaving>(null);
  const [contact, setContact] = useState(false);
  const heading = useScreen(copy.title);

  // Signal back: the sign-out that waited for it can be tried again, so the line saying it could not goes.
  useEffect(() => {
    if (!offline) setLeaving((was) => (was === "stayed" ? null : was));
  }, [offline]);

  async function leave(): Promise<void> {
    setLeaving("going");
    if ((await signOut()) === "still-signed-in") setLeaving("stayed");
  }

  return (
    <main className={styles.screen} data-look="light">
      <header className={styles.head}>
        <h1 className={typeLook("page", styles.title)} ref={heading} tabIndex={-1}>
          {copy.title}
        </h1>
        <SyncLabel wraps />
      </header>
      <p className={styles.name}>{me.name}</p>
      <p className={typeLook("secondary", styles.who)}>
        {copy.who(me.grade, me.city, me.mobile === null ? null : `+91 ${formatMobileField(me.mobile)}`)}
      </p>
      <Quality />
      <Incentives />

      <SectionHead ruled title={copy.account} size="card" className={styles.section} />
      <Account
        onContact={() => {
          setContact(true);
        }}
        onSignOut={() => {
          // Not twice: the first is still signing out.
          if (leaving === "going") return;
          if (unsent > 0 || lost) setLeaving("asking");
          else void leave();
        }}
      />
      {leaving === "stayed" && (
        <p className={typeLook("secondary", styles.stayed)} role="status">
          {leavingCopy.stayed}
        </p>
      )}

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
