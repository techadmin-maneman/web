// A task done by booking the client a visit: a consultation asked for, a first fit to book, a replacement due, a custom
// piece arrived, a visit they were told on a call they have, and a first fit or replacement left partly done, booked again free (src/policy/tasks.ts). The row
// or its drawer opens the panel the client's page books from, started from what the task holds; the task leaves the board once the
// visit is booked, and stays while a payment link for it waits to be paid.

import { VERBS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import type { Prefill } from "../clients/index.ts";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaDate } from "@maneman/web-kit/dates";
import { Suspense, useRef, useState, type ReactNode, type RefObject } from "react";
import type { BookingWindow, Task } from "../api.ts";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { AboutALead } from "./AboutALead.tsx";

/** The booking drawer, loaded when a booking is first opened, so Today's first load leaves the clients' section out. */
const BookVisit = lazyScreen(() => import("../clients/index.ts").then((module) => module.BookVisit));

const WINDOWS: readonly string[] = ["morning", "afternoon", "evening"];
const isWindow = (text: string | null): text is BookingWindow => text !== null && WINDOWS.includes(text);

/** A consultation asked for: its day and window, then the one visit and its code. */
function consultationAsked(facts: Extract<Task["facts"], { group: "consultation_request" }>): Prefill {
  return {
    choice: facts.one_visit ? "one_visit" : "consultation",
    date: facts.date,
    ...(isWindow(facts.window) ? { window: facts.window } : {}),
    ...(facts.one_visit && facts.discount_code !== null ? { code: facts.discount_code } : {}),
  };
}

/**
 * What the booking starts from, by what the task turns on; null for a task not booked so, or of one who asked us not to
 * contact them, which stays for the stock or for what they paid.
 */
function prefillOf(task: Task): Prefill | null {
  const { facts } = task;
  if ("no_contact" in facts && facts.no_contact) return null;
  if (facts.group === "consultation_request") return consultationAsked(facts);
  // The window the fit is offered in, the consultation's.
  if (facts.group === "first_fit_to_book") {
    return { choice: "first_fit", ...(isWindow(facts.fit_window) ? { window: facts.fit_window } : {}) };
  }
  if (facts.group === "replacement_order" || facts.group === "recall_call") return { choice: "replacement" };
  // Told on a call it is booked, or moved with none to move: that kind, on the day they said yes to.
  if (facts.group === "told_booked") return { choice: "consultation", date: indiaDate(facts.to) };
  if (facts.group === "told_moved" && !facts.has_visits)
    return { choice: facts.kind ?? "service", date: indiaDate(facts.to) };
  // A custom piece arrived: the fit it is fitted at.
  if (facts.group === "custom_piece_to_fit") return { choice: facts.fit };
  // A first fit or replacement left partly done is made good, free.
  if (facts.group === "partial_visit" && (facts.kind === "first_fit" || facts.kind === "replacement"))
    return { choice: facts.kind, covers: task.id };
  return null;
}

/** Whether the task is done by booking the client a visit. */
export const booksFrom = (task: Task): boolean => task.person !== null && prefillOf(task) !== null;

interface BookProps {
  readonly task: Task;
  /** Who the task heads with, which the button names to a screen reader. */
  readonly subject: string;
  /** In words, on a client's page; else a row's own. */
  readonly primary?: boolean;
  /** The visit is booked: the task is done. */
  readonly onBooked: () => void;
}

export const BookFromTask = (props: BookProps) => (
  <AboutALead group={props.task.facts.group}>
    <Book {...props} />
  </AboutALead>
);

/** Booking them the visit the task waits for, and what it opens: a drawer, or a step of the one it is in. */
export function useBooking(task: Task, onBooked: () => void, close: () => void = () => undefined) {
  const [open, setOpen] = useState(false);
  const mayBook = useAccess().mayCall("POST /api/visits");
  const prefill = prefillOf(task);
  const person = task.person;
  if (!mayBook || prefill === null || person === null) return null;
  return {
    label: prefill.covers === undefined ? tasks.book : tasks.bookFree,
    opens: () => {
      setOpen(true);
    },
    under: (step: boolean) =>
      open && (
        <Suspense fallback={null}>
          <BookVisit
            clientId={person.id}
            name={person.name}
            mobile={person.mobile}
            prefill={prefill}
            step={step}
            onClose={(booked) => {
              setOpen(false);
              if (booked !== null && booked.outcome !== "awaiting_payment") onBooked();
              else close();
            }}
          />
        </Suspense>
      ),
  };
}

function Book({ task, subject, primary = false, onBooked }: BookProps) {
  const opener = useRef<HTMLButtonElement>(null);
  const booking = useBooking(task, onBooked, () => {
    requestAnimationFrame(() => opener.current?.focus());
  });
  if (booking === null) return null;
  return (
    <>
      <BookButton primary={primary} buttonRef={opener} onClick={booking.opens}>
        {booking.label}
        <VisuallyHidden>{` · ${subject}`}</VisuallyHidden>
      </BookButton>
      {booking.under(false)}
    </>
  );
}

/** A client's page's action in words, or a row's own. */
function BookButton(props: {
  primary: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  children: ReactNode;
}) {
  const shared = { ref: props.buttonRef, "aria-haspopup": "dialog", onClick: props.onClick } as const;
  return props.primary ? (
    <Button {...shared} variant="primary" size="small" inRow>
      {props.children}
    </Button>
  ) : (
    <RowButton icon={VERBS.book} {...shared}>
      {props.children}
    </RowButton>
  );
}
