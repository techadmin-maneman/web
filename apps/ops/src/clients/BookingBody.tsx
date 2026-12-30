// What Book a visit's panel (./BookVisit.tsx) holds between its title and its foot: a name where they have none, the
// steps, what the visit may make good, a code, and why it was refused; or, for an address we do not come to, that in
// place of the days (./BookAddress.tsx). And what ops have asked of the booking so far, and what that comes to.

import { VERBS } from "@maneman/brand/action-icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { Field, TextInput } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { Refusal } from "@maneman/ui/Refusal";
import { Toast } from "@maneman/ui/Toast";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BookingWindow, VisitAvailability } from "../api.ts";
import type { Reading } from "./book-availability.ts";
import { CoverChoice } from "./book-choices.tsx";
import { chosenOf, copy, type Choice, kindOf, type Picked, slotOf } from "./book-slot.ts";
import styles from "./book-visit.module.css";
import { NotServed, type Stopped } from "./BookAddress.tsx";
import { WhatIsBooked, WhenAndWho } from "./BookSteps.tsx";
import { InTheWay } from "./HeldBooking.tsx";
import shared from "./visit-dialog.module.css";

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
export const TITLE_ID = "book-visit-title";

/**
 * What the form says was refused: the booking's own refusal, else a first fit for a client with no hair profile, said
 * as soon as First fit is chosen rather than once the form is filled and sent.
 */
const shownRefusal = (failed: string | null, choice: Choice, offered: VisitAvailability): string | null =>
  failed ?? (choice === "first_fit" && offered.needs_profile ? "no_profile" : null);

/** The add-ons ticked that the visit chosen offers; null where it offers none, as a demo alone never does. */
const tickedOffered = (choice: Choice, offered: VisitAvailability, ticked: readonly string[]) =>
  kindOf(choice) === "consultation" || offered.add_ons.length === 0
    ? null
    : ticked.filter((code) => offered.add_ons.some((addOn) => addOn.code === code));

/** The day kept and its time let go, with who takes it: none is chosen for them in its place. */
export const unpicked = (was: Picked): Picked => ({ ...was, start: undefined, window: undefined, technician: "" });

/** The free remake chosen, while it is still owed, and whether a code may be given: never with one, nor for a consultation. */
function remakeAndCode(offered: VisitAvailability, covers: string, choice: Choice) {
  const cover = offered.owed.some((each) => each.id === covers) ? covers : "";
  return { cover, takesCode: kindOf(choice) !== "consultation" && cover === "" };
}

/** What ops have asked of the booking so far: the kind, the fortnight, the slot picked, a code, a free remake, add-ons. */
export function useAsked(prefill: Prefill) {
  const [choice, setChoice] = useState<Choice>(prefill.choice);
  const [from, setFrom] = useState<string | undefined>(prefill.date);
  const asked = { date: prefill.date, window: prefill.window };
  const [picked, setPicked] = useState<Picked>({ tier: undefined, ...asked, start: undefined, technician: "" });
  const [code, setCode] = useState(prefill.code ?? "");
  const [covers, setCovers] = useState(prefill.covers ?? "");
  const [addOns, setAddOns] = useState<readonly string[]>([]);
  return { choice, setChoice, from, setFrom, picked, setPicked, code, setCode, covers, setCovers, addOns, setAddOns };
}

type Asked = ReturnType<typeof useAsked>;

/** What the choices so far come to, of what was offered: the slot, the time chosen, what is free, what is refused. */
export function comesTo(asked: Asked, offered: VisitAvailability, failed: string | null) {
  const { choice, picked } = asked;
  const slot = slotOf(offered, picked);
  return {
    slot,
    chosen: chosenOf(slot, picked),
    ...remakeAndCode(offered, asked.covers, choice),
    refused: shownRefusal(failed, choice, offered),
    addOns: tickedOffered(choice, offered, asked.addOns),
  };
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
    // Waiting, a button stays focusable (aria-disabled), so it is let go of too.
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
        <div ref={line}>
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

/** A discount code's box, once asked for or handed on; until then, the way to ask for it. */
function CodeOrAdd(props: { code: string; given: boolean; busy: boolean; onCode: (code: string) => void }) {
  // A code typed before the box was last taken away is sent with the booking, so it is seen.
  const [open, setOpen] = useState(props.given || props.code !== "");
  if (open) return <CodeBox code={props.code} busy={props.busy} onCode={props.onCode} />;
  return (
    <IconButton
      size="small"
      d={VERBS.enterCode}
      label={copy.addCode}
      className={styles.addCode}
      onClick={() => {
        setOpen(true);
      }}
    />
  );
}

interface BookingBodyProps {
  readonly nameBox: ReactNode;
  readonly prefill: Prefill;
  readonly asked: Asked;
  readonly offered: VisitAvailability;
  readonly comes: ReturnType<typeof comesTo>;
  readonly busy: boolean;
  readonly reading: Reading;
  /** The refusal a press of Book was answered with, and saying another, or none. */
  readonly failed: string | null;
  readonly onFailed: (failed: null) => void;
  readonly addressing: Stopped;
}

export function BookingBody(props: BookingBodyProps) {
  const { prefill, asked, offered, busy, reading, failed, onFailed, addressing } = props;
  const { choice, code } = asked;
  const { slot, chosen, cover, takesCode, refused, addOns } = props.comes;
  const choose = (next: Partial<Picked>) => {
    onFailed(null);
    asked.setPicked((was) => ({ ...was, ...next }));
  };
  const stopped = offered.address_refusal !== null;
  return (
    <>
      {!stopped && props.nameBox}
      <WhatIsBooked
        {...{ choice, offered, busy, reading }}
        addOns={addOns && { ticked: addOns, free: cover !== "", onTicked: asked.setAddOns }}
        onChoice={(next) => {
          asked.setChoice(next);
          // The time was for the kind before: none is chosen for them in this one.
          choose({ tier: undefined, start: undefined, window: undefined });
        }}
        onTier={(tier) => {
          choose({ tier });
        }}
      />
      <NotServed {...addressing} stopped={stopped} slow={reading.slow} />
      {!stopped && (
        <>
          <WhenAndWho
            {...{ offered, slot, chosen, busy, reading, from: asked.from }}
            onFrom={(from) => {
              asked.setFrom(from);
              // A window was asked for on the days first drawn, not on these.
              asked.setPicked((was) => ({ ...was, window: undefined }));
            }}
            onPick={choose}
          />
          <CoverChoice owed={offered.owed} value={cover} busy={busy} onChoose={asked.setCovers} />
          {takesCode && <CodeOrAdd code={code} given={prefill.code !== undefined} busy={busy} onCode={asked.setCode} />}
          <BookingRefusal {...{ refused, choice }} clientId={addressing.clientId} answered={failed} clear={onFailed} />
        </>
      )}
    </>
  );
}
