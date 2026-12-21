// Booking a visit for a client from the console, in three numbered steps (./BookSteps.tsx): every kind, a day of the
// fortnight, and a time someone is free at, with the technician ops choose or whoever is free. A paid visit goes out as a payment link and is booked once the client pays, or, while
// online payment is off, is paid by UPI at the visit; anything else is booked at once (src/routes/ops/visits.ts). No board draws it (docs/fidelity-method.md).

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { TextButton } from "@maneman/ui/TextLink";
import { Drawer } from "@maneman/ui/Drawer";
import { Field, TextInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { focusIfLost } from "@maneman/ui/arrival";
import { useEffect, useRef, useState } from "react";
import { type BookingWindow, type VisitAvailability, type VisitBooked, type VisitToBook } from "../api.ts";
import { useAvailability } from "./book-availability.ts";
import shared from "./visit-dialog.module.css";
import styles from "./book-visit.module.css";
import { HeldLinkActions, InTheWay } from "./HeldBooking.tsx";
import { Toast } from "@maneman/ui/Toast";
import { CoverChoice } from "./book-choices.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { clientsApi } from "./clients-api.ts";
import { WhatIsBooked, WhenAndWho } from "./BookSteps.tsx";
import { copy, type Choice, kindOf, type Picked, slotOf } from "./book-slot.ts";
import { CLOSE } from "../content.ts";
import { calledOf } from "../lib/called.ts";
import { useNameAsked } from "./BookName.tsx";

/** What a task starts the form with; the client's page starts it with a choice alone. */
export interface Prefill {
  readonly choice: Choice;
  readonly date?: string;
  readonly window?: BookingWindow;
  readonly code?: string;
  /** What the visit makes good, free: one of availability's `owed`. */
  readonly covers?: string;
  /** The label of the hair system in wear, which a replacement replaces. */
  readonly replacing?: string;
}

/** The panel's heading, where the focus lands when what had it goes. */
const TITLE_ID = "book-visit-title";

/** A replacement's "Replaces MM-ESS-0000061-R.", where the hair system in wear is known; nothing for any other visit. */
const replacesLine = (choice: Choice, prefill: Prefill): string =>
  choice === "replacement" && prefill.replacing !== undefined ? `${copy.replaces(prefill.replacing)} ` : "";

/**
 * What the form says was refused: the booking's own refusal, else a first fit for a client with no hair profile, said
 * as soon as First fit is chosen rather than once the form is filled and sent.
 */
const shownRefusal = (failed: string | null, choice: Choice, offered: VisitAvailability): string | null =>
  failed ?? (choice === "first_fit" && offered.needs_profile ? "no_profile" : null);

/** "Wed 23 Sep, 9 am": when the link closes. */
const whenOf = (instant: string) => `${shortDate(indiaDate(instant))}, ${indiaClock(instant)}`;

/** What the foot says is paid: each add-on ticked adds its price to the visit's. */
function payLine(
  choice: Choice,
  offered: VisitAvailability,
  { covered, addOns }: { covered: boolean; addOns: readonly string[] },
) {
  if (covered) return copy.pays.covered;
  if (choice === "one_visit") return copy.pays.oneVisit;
  if (offered.pays === "credit") return copy.pays.credit(offered.credits - 1);
  if (offered.pays === "nothing") return copy.pays.nothing;
  const visit = offered.services.find((service) => service.tier === offered.service.tier)?.price.amount ?? 0;
  const added = offered.add_ons.filter((addOn) => addOns.includes(addOn.code));
  const price = added.reduce((sum, addOn) => sum + addOn.price.amount, visit);
  return offered.pays === "at_visit" ? copy.pays.atVisit(rupees(price)) : copy.pays.link(rupees(price));
}

/** The foot's line: what a replacement replaces, then what is paid. */
const footLine = (choice: Choice, prefill: Prefill, offered: VisitAvailability, paid: Parameters<typeof payLine>[2]) =>
  replacesLine(choice, prefill) + payLine(choice, offered, paid);

/** The add-ons ticked that the visit chosen offers; null where it offers none, as a demo alone never does. */
const tickedOffered = (choice: Choice, offered: VisitAvailability, ticked: readonly string[]) =>
  kindOf(choice) === "consultation" || offered.add_ons.length === 0
    ? null
    : ticked.filter((code) => offered.add_ons.some((addOn) => addOn.code === code));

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
  const summary = copy.summary(booked.service.name, shortDate(booked.date), indiaClock(booked.starts_at), technician);
  const outcome = outcomeOf(booked);
  return (
    <>
      <div role="status">
        <p className={shared.done}>{outcome}</p>
        <p className={shared.done}>{summary}</p>
        {booked.link !== null && (
          <p className={shared.done}>
            {copy.link}: <span className={styles.link}>{booked.link.url}</span>
          </p>
        )}
      </div>
      {booked.link !== null && <HeldLinkActions holdId={booked.hold_id} url={booked.link.url} shown />}
    </>
  );
}

/**
 * Why the booking was refused, and for "Already booked" what it is about, with a held booking to let go. It stands last
 * in the panel, so the answer to a press of Book is brought into view, clear of the foot.
 */
function BookingRefusal({
  refused,
  answered,
  clientId,
  choice,
  clear,
}: {
  refused: string | null;
  /** The refusal a press of Book was answered with; null for one said as the kind is chosen. */
  answered: string | null;
  clientId: string;
  choice: Choice;
  clear: (failed: null) => void;
}) {
  const [letGo, setLetGo] = useState(false);
  // A refusal after it, from another try, ends what was said of the let-go.
  if (letGo && refused !== null) setLetGo(false);
  // Let go, the ask goes with the refusal: the focus lands on the panel's heading rather than on nothing.
  useEffect(() => {
    if (letGo) focusIfLost(document.getElementById(TITLE_ID));
  }, [letGo]);
  // A start refused as taken is chosen no more, so Book, pressed, cannot keep the focus: it goes to the heading too.
  useEffect(() => {
    if (refused !== "taken") return;
    const held = document.activeElement;
    // Waiting, an icon's button stays focusable (aria-disabled), so it is let go of too.
    const waiting =
      held instanceof HTMLButtonElement && (held.disabled || held.getAttribute("aria-disabled") === "true");
    if (waiting) held.blur();
    focusIfLost(document.getElementById(TITLE_ID));
  }, [refused]);
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (answered !== null) line.current?.scrollIntoView({ block: "nearest" });
  }, [answered]);
  return (
    <>
      {refused !== null && (
        <div ref={line} className={styles.refused}>
          <Refusal className={shared.error} said={errorText(copy.errors, { code: refused })} />
        </div>
      )}
      {refused === "already_booked" && (
        <InTheWay
          clientId={clientId}
          kind={kindOf(choice)}
          oneVisit={choice === "one_visit"}
          onLetGo={() => {
            clear(null);
            setLetGo(true);
          }}
        />
      )}
      {letGo && refused === null && <Toast>{copy.inTheWay.letGone}</Toast>}
    </>
  );
}

/** The availability could not be read; ops try again. */
function Unreadable({ onRetry }: { onRetry: () => void }) {
  return (
    <div>
      <Refusal className={shared.error} said={copy.unreadable} />
      <FormActions>
        <Button icon={ACTION_ICONS.refreshCw} variant="outline" size="small" onClick={onRetry}>
          {copy.retry}
        </Button>
      </FormActions>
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

/** A discount code for the visit, where it takes one. */
function CodeBox({ code, busy, onCode }: { code: string; busy: boolean; onCode: (code: string) => void }) {
  return (
    <Field className={shared.field} label={copy.code}>
      {(control) => (
        <TextInput
          {...control}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          value={code}
          disabled={busy}
          onChange={(event) => {
            onCode(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** The panel's foot: what is paid, and Book, which names the day and time once a time is chosen. */
function BookFoot(props: {
  line: string;
  day: string | undefined;
  chosen: string | null;
  busy: boolean;
  blocked: boolean;
}) {
  const { day, chosen } = props;
  const label =
    day === undefined || chosen === null ? copy.chooseTime : copy.bookAt(shortDate(day), indiaClock(chosen));
  return (
    <div className={shared.foot}>
      <p className={shared.pays}>{props.line}</p>
      <SubmitButton icon={ACTION_ICONS.calendarPlus} busy={props.busy} disabled={chosen === null || props.blocked}>
        {props.busy ? copy.booking : label}
      </SubmitButton>
    </div>
  );
}

/** The free remake chosen, while it is still owed, and whether a code may be given: never with one, nor for a consultation. */
function remakeAndCode(offered: VisitAvailability, covers: string, choice: Choice) {
  const cover = offered.owed.some((each) => each.id === covers) ? covers : "";
  return { cover, takesCode: kindOf(choice) !== "consultation" && cover === "" };
}

/** What ops have asked of the booking so far: the kind, the fortnight, the slot picked, a code, a free remake, add-ons. */
function useAsked(prefill: Prefill) {
  const [choice, setChoice] = useState<Choice>(prefill.choice);
  const [from, setFrom] = useState<string | undefined>(prefill.date);
  const asked = { date: prefill.date, window: prefill.window };
  const [picked, setPicked] = useState<Picked>({ tier: undefined, ...asked, start: undefined, technician: "" });
  const [code, setCode] = useState(prefill.code ?? "");
  const [covers, setCovers] = useState(prefill.covers ?? "");
  const [addOns, setAddOns] = useState<readonly string[]>([]);
  return { choice, setChoice, from, setFrom, picked, setPicked, code, setCode, covers, setCovers, addOns, setAddOns };
}

/** A discount code's box, once asked for or handed on; until then, the way to ask for it. */
function CodeOrAdd(props: { code: string; given: boolean; busy: boolean; onCode: (code: string) => void }) {
  const [open, setOpen] = useState(props.given);
  if (open) return <CodeBox code={props.code} busy={props.busy} onCode={props.onCode} />;
  return (
    <TextButton
      className={styles.addCode}
      icon={ACTION_ICONS.ticketPercent}
      compact
      onClick={() => {
        setOpen(true);
      }}
    >
      {copy.addCode}
    </TextButton>
  );
}

/** Whom a visit is booked for: their number stands for the name where they have given none. */
interface BookedFor {
  readonly clientId: string;
  readonly name: string;
  /** Left out where they are sure to have a name. */
  readonly mobile?: string | undefined;
  readonly prefill: Prefill;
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
function BookingDrawer({ clientId, name, mobile = "", prefill, onBooked, onDismiss }: BookingDrawerProps) {
  const { choice, setChoice, from, setFrom, picked, setPicked, code, setCode, covers, setCovers, ...ticks } =
    useAsked(prefill);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const asked = useNameAsked(name, busy);
  const { loaded, retry, refuse, reading } = useAvailability(clientId, choice, { tier: picked.tier, from, ...ticks });
  const frame = { titleId: TITLE_ID, title: copy.title(calledOf(name, mobile)), close: busy ? null : CLOSE, onDismiss };

  const choose = (next: Partial<Picked>) => {
    setFailed(null);
    setPicked((was) => ({ ...was, ...next }));
  };
  if (loaded.state !== "loaded")
    return (
      <Drawer {...frame}>
        {loaded.state === "failed" ? <Unreadable onRetry={retry} /> : <p className={shared.note}>{copy.loading}</p>}
      </Drawer>
    );

  const offered = loaded.value;
  const slot = slotOf(offered, picked);
  const { day, start, window, technician } = slot;
  // A time is chosen once ops pick one, or a window was asked for, as Tasks hands one on.
  const chosen = picked.start !== undefined || picked.window !== undefined ? (start?.starts_at ?? null) : null;
  const { cover, takesCode } = remakeAndCode(offered, covers, choice);
  const refused = shownRefusal(failed, choice, offered);
  const addOns = tickedOffered(choice, offered, ticks.addOns);

  const book = () =>
    once(async () => {
      if (day === undefined || start === undefined || window === undefined || chosen === null) return;
      if (!asked.isReady()) return;
      setFailed(null);
      const visit = { clientId, name: asked.typed, choice, tier: offered.service.tier, window, technician, code };
      const at = { date: day.date, startsAt: start.starts_at, covers: cover, addOns: addOns ?? [] };
      const answer = await clientsApi.bookVisit(visitOf({ ...visit, ...at }));
      if (answer.ok) onBooked(answer.body, asked.typed);
      // A start refused as taken is not offered again here, and the days are read afresh for what is free now.
      else if (answer.code === "taken") {
        refuse(start.starts_at);
        setPicked((was) => ({ ...was, start: undefined, window: undefined, technician: "" }));
      }
      setFailed(answer.ok ? null : asked.saidBeneath(answer));
    });

  return (
    <Drawer
      {...frame}
      onSubmit={(event) => {
        event.preventDefault();
        void book();
      }}
      foot={
        <BookFoot
          line={
            reading.slow
              ? copy.loading
              : footLine(choice, prefill, offered, { covered: cover !== "", addOns: addOns ?? [] })
          }
          day={day?.date}
          chosen={chosen}
          busy={busy}
          blocked={refused === "no_profile" || reading.finding}
        />
      }
    >
      {asked.box}
      <WhatIsBooked
        choice={choice}
        offered={offered}
        busy={busy}
        reading={reading}
        addOns={addOns && { ticked: addOns, free: cover !== "", onTicked: ticks.setAddOns }}
        onChoice={(next) => {
          setChoice(next);
          choose({ tier: undefined, start: undefined });
        }}
        onTier={(tier) => {
          choose({ tier });
        }}
      />
      <WhenAndWho {...{ offered, slot, chosen, busy, reading, from }} onFrom={setFrom} onPick={choose} />
      <CoverChoice owed={offered.owed} value={cover} busy={busy} onChoose={setCovers} />
      {takesCode && <CodeOrAdd code={code} given={prefill.code !== undefined} busy={busy} onCode={setCode} />}
      <BookingRefusal {...{ refused, clientId, choice }} answered={failed} clear={setFailed} />
    </Drawer>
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
    <Drawer
      titleId="book-visit-title"
      title={copy.title(typed ?? whose.name)}
      close={CLOSE}
      onDismiss={() => {
        onClose(booked);
      }}
    >
      <Booked booked={booked} />
    </Drawer>
  );
}
