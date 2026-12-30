// Booking a visit for a client from the console, once their address is whole and one we come to (./BookAddress.tsx), in
// three numbered steps (./BookSteps.tsx): every kind, a day of the
// fortnight, and a time someone is free at, with the technician ops choose or whoever is free. A paid visit goes out as a payment link and is booked once the client pays, or, while
// online payment is off, is paid by UPI at the visit; anything else is booked at once (src/routes/ops/visits.ts). No board draws it (docs/fidelity-method.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Drawer } from "@maneman/ui/Drawer";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { clockOf } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useState, type ComponentProps } from "react";
import { type BookingWindow, type VisitAvailability, type VisitBooked, type VisitToBook } from "../api.ts";
import { useAvailability } from "./book-availability.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./visit-dialog.module.css";
import styles from "./book-visit.module.css";
import { HeldLinkActions } from "./HeldBooking.tsx";
import { payLines } from "./book-pays.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { givenAddress } from "../content/given-address.ts";
import { dayTime, plainDay } from "@maneman/web-kit/plain-date";
import { clientsApi } from "./clients-api.ts";
import { copy, type Choice, kindOf } from "./book-slot.ts";
import { calledOf } from "../lib/called.ts";
import { useNameAsked } from "./BookName.tsx";
import { AddressFirst, type SavedAddress } from "./BookAddress.tsx";
import { BookingBody, comesTo, type Prefill, TITLE_ID, unpicked, useAsked } from "./BookingBody.tsx";

const NOTE = typeLook("body", shared.note);

/** A replacement's "Replaces MM-ESS-0000061-R.", where the hair system in wear is known; nothing for any other visit. */
const replacesLine = (choice: Choice, prefill: Prefill): string =>
  choice === "replacement" && prefill.replacing !== undefined ? `${copy.replaces(prefill.replacing)} ` : "";

/** The foot's lines: what a replacement replaces, then what is paid. */
const footLines = (
  choice: Choice,
  prefill: Prefill,
  offered: VisitAvailability,
  paid: Parameters<typeof payLines>[2],
) => payLines(choice, offered, paid, replacesLine(choice, prefill));

/** "Wed 23 Sep, 9:00 am": when the link closes. */
const whenOf = (instant: string) => dayTime(instant);

/** What came of the booking: booked, on its way, or a link sent and the slot held until it closes. */
function outcomeOf(booked: VisitBooked): string {
  if (booked.link !== null) {
    const said = booked.link.texted ? copy.outcomes.awaiting_payment : copy.outcomes.not_texted;
    return said(rupees(booked.price.amount), whenOf(booked.link.open_until));
  }
  if (booked.outcome === "booked") return copy.outcomes.booked;
  return copy.outcomes.being_booked;
}

function Booked({ booked }: { booked: VisitBooked }) {
  const { name } = booked.technician;
  const technician = booked.technician_draft ? copy.draftTechnician(name) : name;
  const summary = copy.summary(booked.service.name, plainDay(booked.date), clockOf(booked.starts_at), technician);
  const outcome = outcomeOf(booked);
  return (
    <>
      <div role="status">
        <p className={typeLook("body", shared.done)}>{outcome}</p>
        <p className={typeLook("body", shared.done)}>{summary}</p>
        {booked.link !== null && (
          <p className={typeLook("body", shared.done)}>
            {copy.link}: <span className={styles.link}>{booked.link.url}</span>
          </p>
        )}
      </div>
      {booked.link !== null && <HeldLinkActions holdId={booked.hold_id} url={booked.link.url} shown />}
    </>
  );
}

/** The availability could not be read; ops try again. */
function Unreadable({ onRetry }: { onRetry: () => void }) {
  return (
    <div>
      <Refusal className={shared.error} said={copy.unreadable} />
      <div className={form.actions} data-panel-foot="">
        <Button icon={VERBS.retry} variant="secondary" onClick={onRetry}>
          {copy.retry}
        </Button>
      </div>
    </div>
  );
}

/**
 * The visit as the API books it: the technician only where ops chose one, what it makes good where it makes good
 * something, else a code where the kind takes one.
 */
function visitOf(chosen: {
  clientId: string;
  name: string | undefined;
  choice: Choice;
  tier: string;
  date: string;
  window: BookingWindow;
  startsAt: string;
  technician: string;
  code: string;
  covers: string;
  addOns: readonly string[];
}): VisitToBook {
  const takesCode = kindOf(chosen.choice) !== "consultation" && chosen.covers === "";
  return {
    client: chosen.clientId,
    ...(chosen.name === undefined ? {} : { name: chosen.name }),
    kind: kindOf(chosen.choice),
    tier: chosen.tier,
    date: chosen.date,
    window: chosen.window,
    starts_at: chosen.startsAt,
    ...(chosen.technician === "" ? {} : { technician: chosen.technician }),
    ...(chosen.choice === "one_visit" ? { one_visit: true } : {}),
    ...(takesCode && chosen.code.trim() !== "" ? { code: chosen.code.trim() } : {}),
    ...(chosen.covers === "" ? {} : { covers: chosen.covers }),
    ...(chosen.addOns.length === 0 ? {} : { add_ons: [...chosen.addOns] }),
  };
}

/** The panel's foot: what is paid, and Book, which names the day and time once a time is chosen. */
function BookFoot(props: {
  lines: readonly string[];
  day: string | undefined;
  chosen: string | null;
  busy: boolean;
  blocked: boolean;
}) {
  const { day, chosen } = props;
  const label = day === undefined || chosen === null ? copy.chooseTime : copy.bookAt(plainDay(day), clockOf(chosen));
  return (
    <div className={shared.foot}>
      {props.lines.length === 1 ? (
        <p className={typeLook("body", shared.pays)}>{props.lines[0]}</p>
      ) : (
        <div>
          {props.lines.map((line) => (
            <p key={line} className={typeLook("body", shared.pays)}>
              {line}
            </p>
          ))}
        </div>
      )}
      <Button
        type="submit"
        variant="primary"
        busy={props.busy}
        busyLabel={copy.booking}
        disabled={chosen === null || props.blocked}
      >
        {label}
      </Button>
    </div>
  );
}

/** What the booking is drawn in: a drawer of its own, or a step of the one that opened it, with Back. */
function Frame({ step, onClose, ...rest }: ComponentProps<typeof Drawer> & { title: string; step: boolean }) {
  return step ? <DrawerStep {...rest} onBack={onClose} /> : <Drawer {...rest} onClose={onClose} />;
}

/** Whom a visit is booked for: their number stands for the name where they have given none. */
interface BookedFor {
  readonly clientId: string;
  readonly name: string;
  /** Left out where they are sure to have a name. */
  readonly mobile?: string | undefined;
  readonly prefill: Prefill;
  /** Whether the drawer it opens from holds it, as a step. */
  readonly step?: boolean;
  /** An address saved for them here, for a page that shows it. */
  readonly onAddress?: (address: SavedAddress) => void;
}

interface BookingDrawerProps extends BookedFor {
  /** The visit booked, and the name typed for someone who had none. */
  readonly onBooked: (booked: VisitBooked, typed: string | undefined) => void;
  readonly onDismiss: () => void;
}

/**
 * The panel while it books: a name where they have none, the three steps, what it may make good, a code, and its foot.
 * It stays open as the booking is sent: left then, a visit would be booked with ops never told, and booked again.
 */
function BookingDrawer(props: BookingDrawerProps) {
  const { clientId, name, mobile = "", prefill, step = false, onBooked, onDismiss } = props;
  const asked = useAsked(prefill);
  const { choice, picked, setPicked, from, addOns: ticked } = asked;
  const [failed, setFailed] = useState<string | null>(null);
  const [turnedAway, setTurnedAway] = useState(false);
  const [given, setGiven] = useState(false);
  const [busy, once] = useOneAtATime();
  const named = useNameAsked(name, busy);
  const read = useAvailability(clientId, choice, { tier: picked.tier, from, addOns: ticked });
  const { loaded, reading, readAgain } = read;
  const frame = { step, titleId: TITLE_ID, title: copy.title(calledOf(name, mobile)), busy, onClose: onDismiss };

  if (loaded.state !== "loaded")
    return (
      <Frame {...frame}>
        {loaded.state === "failed" ? <Unreadable onRetry={read.retry} /> : <p className={NOTE}>{copy.loading}</p>}
      </Frame>
    );

  const offered = loaded.value;
  const { address, address_refusal: stopped } = offered;
  // The time picked was for another address, or another kind: at the next, it may be no time of theirs.
  if (stopped !== null && picked.start !== undefined) setPicked(unpicked);
  const onSaved = (saved: SavedAddress) => {
    props.onAddress?.(saved);
    say({ words: givenAddress.saved });
    setFailed(null);
    setGiven(stopped === "address_required");
    // A window asked for was at the address before, where it was a whole one.
    if (stopped === "not_served") setPicked(unpicked);
    readAgain();
  };
  // Put right elsewhere meanwhile, the address is no longer why.
  if (turnedAway && !reading.finding && stopped !== "address_required") setTurnedAway(false);
  const pincode = offered.address_pincode;
  const addressing = { clientId, address, pincode, finding: reading.finding, given, onSaved };
  if (stopped === "address_required")
    return (
      <Frame {...frame}>
        <AddressFirst {...addressing} titleId={TITLE_ID} refused={turnedAway} onCancel={onDismiss} />
      </Frame>
    );

  const comes = comesTo(asked, offered, failed);
  const { chosen, cover, refused } = comes;
  const { day, start, window, technician } = comes.slot;
  const addOns = comes.addOns ?? [];

  const book = () =>
    once(async () => {
      if (day === undefined || start === undefined || window === undefined || chosen === null) return;
      if (!named.isReady()) return;
      setFailed(null);
      const visit = { clientId, name: named.typed, choice, window, technician, code: asked.code };
      const at = { date: day.date, startsAt: start.starts_at, covers: cover, addOns };
      const answer = await clientsApi.bookVisit(visitOf({ ...visit, ...at, tier: offered.service.tier }));
      if (answer.ok) {
        onBooked(answer.body, named.typed);
        return;
      }
      const ofAddress = answer.code === "address_required" || answer.code === "not_served";
      if (ofAddress || answer.code === "taken") setPicked(unpicked);
      // A start refused as taken is not offered again here, and the days are read afresh for what is free now.
      if (answer.code === "taken") read.refuse(start.starts_at);
      // The address went meanwhile: the days read again say so in their place.
      setTurnedAway(ofAddress);
      if (ofAddress) readAgain();
      else setFailed(named.saidBeneath(answer));
    });

  const lines = () => footLines(choice, prefill, offered, { covered: cover !== "", addOns });
  const blocked = refused === "no_profile" || reading.finding;
  return (
    <Frame
      {...frame}
      onSubmit={(event) => {
        event.preventDefault();
        void book();
      }}
      foot={
        stopped === null && (
          <BookFoot lines={reading.slow ? [copy.loading] : lines()} day={day?.date} {...{ chosen, busy, blocked }} />
        )
      }
    >
      <BookingBody
        {...{ prefill, asked, offered, comes, busy, reading, failed, addressing }}
        nameBox={named.box}
        onFailed={setFailed}
      />
    </Frame>
  );
}

/**
 * The panel ops book a visit in, for one client. Closing it says whether a visit was booked, or a link sent, so the
 * page can read the client's record again.
 */
export function BookVisit({
  onClose,
  ...whose
}: BookedFor & { readonly onClose: (booked: VisitBooked | null) => void }) {
  const [booked, setBooked] = useState<VisitBooked | null>(null);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  if (booked === null)
    return (
      <BookingDrawer
        {...whose}
        onBooked={(next, named) => {
          setBooked(next);
          setTyped(named);
        }}
        onDismiss={() => {
          onClose(null);
        }}
      />
    );
  return (
    <Frame
      step={whose.step === true}
      titleId={TITLE_ID}
      title={copy.title(typed ?? whose.name)}
      onClose={() => {
        onClose(booked);
      }}
    >
      <Booked booked={booked} />
    </Frame>
  );
}
