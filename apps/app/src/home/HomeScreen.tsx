// Home: "One card, one prompt, nothing else." The next visit: a consultation as the design draws it,
// with what to expect, and any other visit as Home draws it, with its technician (VisitCard.tsx). A consultation from
// the site shows as the design's consultation card until its day has passed, saying so while it is only asked for. A visit not yet closed stays
// here until it is, so Home never says nothing is booked, nor offers the booking again, while one is under way. Nor
// while a visit paid for, or booked free, waits to be booked: Home says it is being booked, and that the payment is in
// (ADR 0068). A consultation and fit in one visit says it is paid only if the client goes ahead, and has its own
// steps to expect;
// one booked on /book shows as booked before it is a visit, as the site's consultation does.
//
// Beneath the card, the line to accept before we service a patch we did not supply (ADR 0406; the card leads with it
// once the visit is under way), a one visit's payment
// while the client owes it, the credit tile while there is a balance, its one prompt, and an invoice just issued as a
// row beneath that (src/domain/clients/home-prompt.ts). Where the prompt offers the next visit, it is Home's one way to
// book it, with the sheet opened on its day and window; a replacement is booked here like any other visit.

import { textLinkLook } from "@maneman/ui/TextLink";
import { BookButton, BookNext, type ChangingVisit } from "../booking/index.ts";
import { NumberedSteps } from "@maneman/ui/NumberedSteps";
import { ButtonLink } from "@maneman/ui/Button";
import { CLIENT_ICONS, GLYPHS } from "@maneman/brand/icons";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { dayMonth, hourInIndia, monthInIndia, shortDate, todayInIndia, weekdayName } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { Me, OneVisitPrice, VisitSummary } from "../api.ts";
import { BOOKING_URL, home, messages, ONE_VISIT, VISIT_TYPES, windowText } from "../content.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDay } from "@maneman/web-kit/plain-date";
import { bookingName, oneVisitOf } from "../lib/visit.ts";
import { useSession } from "../session.ts";
import { AppLink, Shell } from "../frame/Shell.tsx";
import { nextVisitWords, replacementLine } from "./next-visit-words.ts";
import {
  Actions,
  changingOf,
  daysAway,
  Fact,
  hasBegun,
  notingOf,
  OneVisitTerms,
  VisitCard,
  whenText,
  type NotingVisit,
} from "./VisitCard.tsx";
import { ProposedMove } from "./ProposedMove.tsx";
import { CustomOrderCard } from "./CustomOrderCard.tsx";
import { InvoiceLine } from "./InvoiceLine.tsx";
import { HeldBookingCard, offersHeldFit } from "./HeldBookingCard.tsx";
import { RemakeCard } from "./RemakeCard.tsx";
import { Missed, PaymentOwed } from "./HomeNotes.tsx";
import { useOwnPatchAsk, type OwnPatchAsk } from "./own-patch-ask.ts";
import { OwnPatchCard } from "./OwnPatchCard.tsx";
import { useAddOnAsks } from "./add-on-asks.ts";
import { AddOnCards } from "./AddOnCards.tsx";
import { HairSystemBlock } from "./HairSystemBlock.tsx";
import { HomeRows } from "./HomeRows.tsx";
import { QuestionsRow } from "./QuestionsRow.tsx";
import { ServiceOwnPatch } from "./ServiceOwnPatch.tsx";
import { isLive, leadsWithOwnPatch, LiveCard } from "./LiveCard.tsx";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./home.module.css";

import { firstNameOf } from "@rules/lib/names.ts";

/** The card's line above the day: the visit's kind where it is a first fit or a replacement. */
const labelOf = (visit: VisitSummary): string =>
  visit.type === "first_fit" || visit.type === "replacement" ? home.next.labels[visit.type] : home.next.label;

export function HomeScreen() {
  const { me, offline } = useSession();
  const invoice = me.invoice;
  const owed = me.payment_owed;
  // A recall leads Home above whatever else is booked, until its replacement is; with nothing booked it is Home.
  const booked = me.next_visit !== null || me.consultation !== null || me.being_booked !== null;
  const next = me.next_visit;
  const fitBooked = next !== null && (next.type === "first_fit" || next.type === "replacement");
  const recallFirst = me.remake?.why === "recall" && booked ? me.remake : null;
  const ownPatch = useOwnPatchAsk();
  const addOns = useAddOnAsks();
  return (
    <Shell header={{ kind: "home" }} tab="/" kept>
      <div className={styles.home}>
        <h1 className={typeLook("page", styles.greeting)}>{home.greeting(hourInIndia(apiNow()), me.first_name)}</h1>
        {recallFirst !== null && <RemakeCard remake={recallFirst} />}
        {me.missed_visit !== null && <Missed missed={me.missed_visit} />}
        <HomeBody me={me} offline={offline} ownPatch={ownPatch} />
        {ownPatch !== null && !leadsWithOwnPatch(next) && <OwnPatchCard ask={ownPatch} />}
        <AddOnCards asks={addOns} />
        {owed !== null && <PaymentOwed owed={owed} />}
        {me.prompt !== null && !offersHeldFit(me) && <Prompt prompt={me.prompt} />}
        <HeldBookingCard fitHeld={me.first_fit_held} held={me.visit_held} offline={offline} />
        <CustomOrderCard fitBooked={fitBooked} toPay={me.custom_order_to_pay} offline={offline} />
        {invoice !== null && <InvoiceLine invoice={invoice} />}
        <HairSystemBlock me={me} />
        <HomeRows me={me} />
      </div>
    </Shell>
  );
}

function HomeBody({ me, offline, ownPatch }: { me: Me; offline: boolean; ownPatch: OwnPatchAsk | null }) {
  const visit = me.next_visit;
  // On its day, or once begun, any visit is the live card: a consultation and a one visit too.
  if (visit !== null && isLive(visit, todayInIndia(apiNow()))) {
    return (
      <>
        <section aria-labelledby="next">
          <LiveCard visit={visit} label={{ id: "next" }} ownPatch={ownPatch} />
        </section>
        <QuestionsRow />
      </>
    );
  }
  if (visit?.type === "consultation") {
    return (
      <Consultation
        date={visit.date}
        when={whenText(visit)}
        place={visit.place}
        changing={changingOf(visit, VISIT_TYPES.consultation)}
        noting={notingOf(visit)}
        begun={hasBegun(visit)}
        technician={visit.technician}
        technicianPending={visit.technician_pending}
        proposal={visit.proposed_move === null ? null : { visitId: visit.id, move: visit.proposed_move }}
      />
    );
  }
  if (visit !== null && oneVisitOf(visit) !== null) return <OneVisit visit={visit} />;
  if (visit !== null) {
    return (
      <>
        <section aria-labelledby="next">
          <VisitCard visit={visit} label={{ id: "next", text: labelOf(visit) }} />
        </section>
        <QuestionsRow />
      </>
    );
  }
  if (me.consultation !== null) return <ProposedConsultation consultation={me.consultation} />;
  if (me.being_booked !== null) {
    const price = oneVisitOf(me.being_booked);
    if (price === null) return <BeingBooked booking={me.being_booked} />;
    // A one visit booked on /book is booked, as the site told the client; ops move it.
    const { date, window, hours } = me.being_booked;
    return (
      <Consultation date={date} when={windowText(window, hours)} place="" changing={null} noting={null} price={price} />
    );
  }
  if (me.remake !== null) return <RemakeCard remake={me.remake} />;
  if (me.state !== "fitted" && me.consulted !== null && me.booking.types.includes("first_fit")) {
    return <Consulted consulted={me.consulted} services={me.booking.services} held={me.first_fit_held} />;
  }
  if (me.state === "fitted" || me.booking.types.includes("first_fit")) {
    return <NothingNext booksBelow={me.prompt?.kind === "next_visit" || me.first_fit_held} />;
  }
  return <NothingBooked me={me} offline={offline} />;
}

/**
 * A consultation booked on the site, or asked for there and not yet booked, before any visit is on record: ops move
 * it, and a note goes to them on WhatsApp.
 */
function ProposedConsultation({ consultation }: { consultation: NonNullable<Me["consultation"]> }) {
  return (
    <Consultation
      date={consultation.date}
      when={windowText(consultation.window, consultation.hours)}
      place={consultation.place}
      changing={null}
      noting={null}
      requested={consultation.requested}
      price={oneVisitOf(consultation)}
    />
  );
}

/** The design: the consultation card on ink, and what to expect on paper until it begins. */
function Consultation(props: {
  date: string;
  /** The window, or where a consultation that has begun stands. */
  when: string;
  place: string;
  /** Null for a consultation from the site: ops move it. */
  changing: ChangingVisit | null;
  /** Null for a consultation from the site: a note goes to ops on WhatsApp. */
  noting: NotingVisit | null;
  begun?: boolean;
  /** Asked for on the site, and not yet booked. */
  requested?: boolean;
  /** The consultation and the first fit in one visit: its code, and whether it leaves nothing to pay. */
  price?: OneVisitPrice | null;
  /** Who is coming, once a technician has the visit. */
  technician?: { readonly initials: string; readonly name: string } | null;
  /** Whether who is coming is still to be confirmed, the day before. */
  technicianPending?: boolean;
  /** A move to another day ops asked the client to confirm, still open. */
  proposal?: { readonly visitId: string; readonly move: NonNullable<VisitSummary["proposed_move"]> } | null;
}) {
  const { me } = useSession();
  const copy = home.consultation;
  // For the WhatsApp message its buttons write.
  const date = shortDate(props.date);
  const begun = props.begun === true;
  const price = props.price ?? null;
  const oneVisit = price !== null;
  const proposal = props.proposal ?? null;
  return (
    <>
      <section aria-labelledby="consultation">
        <div className={styles.card} data-ground="ink">
          <h2 className={typeLook("caption", styles.eyebrow)} id="consultation">
            {oneVisit ? copy.labelOneVisit : copy.label}
          </h2>
          <p className={typeLook("page", styles.date)}>
            {keptWhole(`${weekdayName(props.date)} ${dayMonth(props.date)}`)}
          </p>
          {!begun && (
            <p className={typeLook("secondary", classes(strong, styles.away))}>{home.away(daysAway(props.date))}</p>
          )}
          <ul className={typeLook("secondary", styles.facts)}>
            <Fact icon={GLYPHS.clock}>
              {props.when}
              {props.requested === true && <span className={styles.factNote}>{copy.requested}</span>}
            </Fact>
            {props.place !== "" && <Fact icon={GLYPHS.pin}>{props.place}</Fact>}
            {!oneVisit && <Fact icon={CLIENT_ICONS.receipt}>{copy.free}</Fact>}
            {props.technicianPending === true && <Fact icon={CLIENT_ICONS.user}>{home.technicianPending}</Fact>}
          </ul>
          {props.technician !== undefined && props.technician !== null && (
            <div className={styles.technician}>
              <span className={styles.initials} aria-hidden="true">
                {props.technician.initials}
              </span>
              <p className={styles.who}>{firstNameOf(props.technician.name)}</p>
            </div>
          )}
          {price !== null && <OneVisitTerms price={price} />}
          {!begun && proposal !== null && <ProposedMove visitId={proposal.visitId} proposal={proposal.move} />}
          {!begun && (
            <Actions
              what={oneVisit ? ONE_VISIT : VISIT_TYPES.consultation}
              date={date}
              changing={props.changing}
              noting={props.noting}
              proposed={proposal !== null}
            />
          )}
        </div>
      </section>
      <QuestionsRow />
      {!begun && (
        <WhatToExpect
          label={oneVisit ? home.expect.labelOneVisit : home.expect.label}
          steps={oneVisit ? oneVisitExpected(me) : home.expect.steps}
        />
      )}
    </>
  );
}

/** What to expect at a one visit: paid by a link once fitted, or in the app before the fit (ADR 0358). */
const oneVisitExpected = (me: Me): readonly string[] =>
  me.booking.pay_before_fit ? home.oneVisit.expectInApp : home.oneVisit.expect;

/** A consultation and fit in one visit on record: its card, with how it is paid, and what to expect. */
function OneVisit({ visit }: { visit: NonNullable<Me["next_visit"]> }) {
  const { me } = useSession();
  return (
    <>
      <section aria-labelledby="next">
        <VisitCard visit={visit} label={{ id: "next", text: home.oneVisit.label }} />
      </section>
      <QuestionsRow />
      {!hasBegun(visit) && <WhatToExpect label={home.expect.labelOneVisit} steps={oneVisitExpected(me)} />}
    </>
  );
}

function WhatToExpect({ label, steps }: { label: string; steps: readonly string[] }) {
  return (
    <section className={styles.expect} aria-labelledby="expect">
      <h2 className={typeLook("card", styles.label)} id="expect">
        {label}
      </h2>
      <NumberedSteps steps={steps} />
    </section>
  );
}

/**
 * A visit paid for, or booked free, that is not booked yet: never said to be booked, nor its money gone. It promises
 * a WhatsApp only where one will go.
 */
function BeingBooked({ booking }: { booking: NonNullable<Me["being_booked"]> }) {
  const copy = home.beingBooked;
  return (
    <section aria-labelledby="next">
      <div className={styles.card} data-ground="ink">
        <h2 className={typeLook("caption", styles.eyebrow)} id="next">
          {home.next.label}
        </h2>
        <p className={typeLook("page", styles.date)}>{plainDay(booking.date)}</p>
        <p className={typeLook("body", styles.window)}>{windowText(booking.window, booking.hours)}</p>
        <p className={typeLook("secondary", styles.place)}>{bookingName(booking)}</p>
        <p className={typeLook("body", styles.free)}>{booking.paid ? copy.paid : copy.free}</p>
        {booking.told && <p className={typeLook("body", styles.free)}>{copy.told}</p>}
      </div>
    </section>
  );
}

type PromptOf<Kind extends NonNullable<Me["prompt"]>["kind"]> = Extract<NonNullable<Me["prompt"]>, { kind: Kind }>;

/** Home's one prompt: the address to add as a row; the next visit or a replacement as a line and the way to book it. */
function Prompt({ prompt }: { prompt: NonNullable<Me["prompt"]> }) {
  switch (prompt.kind) {
    case "address":
      return (
        <ListRows>
          <ListRow icon={GLYPHS.pin} title={home.prompt.addAddress} to="/profile/address" chevron />
        </ListRows>
      );
    case "next_visit":
      return <NextVisitPrompt prompt={prompt} />;
    case "replacement_due":
      return <ReplacementPrompt prompt={prompt} />;
  }
}

/** What WhatsApp opens with for each visit the prompt offers, while self-serve booking is off. */
const BOOK_MESSAGES = {
  service: messages.book,
  replacement: messages.bookReplacement,
  first_fit: messages.bookFirstFit,
} as const;

/** The next visit, booked on its day and window; beside a service, the replacement once that may be booked. */
function NextVisitPrompt({ prompt }: { prompt: PromptOf<"next_visit"> }) {
  const { me } = useSession();
  const words = nextVisitWords(prompt, monthInIndia(apiNow()));
  // A replacement offered first still leaves the free service visits they hold to use.
  const freeService = prompt.type === "replacement" && me.credits !== null && me.booking.types.includes("service");
  return (
    <div className={styles.prompt}>
      <p className={typeLook("body")}>{words.line}</p>
      <div className={styles.promptActions}>
        <BookButton
          quiet
          className={styles.promptLink}
          type={prompt.type}
          tier={prompt.tier}
          offer={{ date: prompt.date, window: prompt.window }}
          label={words.book}
          message={BOOK_MESSAGES[prompt.type]}
        />
        {prompt.type === "replacement" && <Involves />}
        {freeService && (
          <BookButton
            quiet
            className={styles.promptLink}
            type="service"
            label={home.next.useCredit}
            message={messages.book}
          />
        )}
        {prompt.replacement_bookable && (
          <BookButton
            quiet
            className={styles.promptLink}
            type="replacement"
            label={home.next.orReplacement}
            message={messages.bookReplacement}
          />
        )}
      </div>
    </div>
  );
}

/** The month the piece in wear falls due, never a day of it, once that month may be booked. */
function ReplacementPrompt({ prompt }: { prompt: PromptOf<"replacement_due"> }) {
  const thisMonth = monthInIndia(apiNow());
  return (
    <div className={styles.prompt}>
      <p className={typeLook("body")}>{replacementLine(prompt.month, thisMonth)}</p>
      <div className={styles.promptActions}>
        <BookButton
          quiet
          className={styles.promptLink}
          type="replacement"
          tier={prompt.tier}
          // The strip starts with the month the piece falls due, never on a day of it.
          {...(prompt.month > thisMonth ? { from: `${prompt.month}-01` } : {})}
          label={home.prompt.bookReplacement}
          message={messages.bookReplacement}
        />
        <Involves />
      </div>
    </div>
  );
}

/** "See what that involves": the app's own page on a replacement, in place of a WhatsApp message to us. */
function Involves() {
  return (
    <AppLink className={textLinkLook({ tone: "brass", tight: true, className: styles.promptLink })} to="/hair-patch">
      <span>{home.prompt.involves}</span>
    </AppLink>
  );
}

/**
 * A client with no visit booked who may book the next. Where the prompt beneath offers the next visit, or a first fit
 * held there waits to be paid, that is the one next step; else the first fit, or the visit the app offers, is booked
 * from here.
 */
function NothingNext({ booksBelow }: { booksBelow: boolean }) {
  return (
    <section className={typeLook("secondary", styles.nothing)} aria-labelledby="next">
      <h2 className={typeLook("caption", styles.eyebrow)} id="next">
        {home.next.label}
      </h2>
      <p>{home.next.none}</p>
      {!booksBelow && <BookNext className={styles.book} offerOther={false} />}
      <ServiceOwnPatch />
    </section>
  );
}

/**
 * The consultation done and the first fit not yet booked: its day, who came, the hair system they recommended where
 * it is offered, and the first fit to book, which the sheet opens on that hair system; none to book while one is held.
 */
function Consulted({
  consulted,
  services,
  held,
}: {
  consulted: NonNullable<Me["consulted"]>;
  services: Me["booking"]["services"];
  held: boolean;
}) {
  const copy = home.consulted;
  const technician = consulted.technician === null ? null : firstNameOf(consulted.technician.name);
  const product = services.find((service) => service.type === "first_fit" && service.tier === consulted.recommended);
  return (
    <section className={typeLook("secondary", styles.nothing)} aria-labelledby="consulted">
      <h2 className={typeLook("caption", styles.eyebrow)} id="consulted">
        {copy.label}
      </h2>
      <p className={styles.consultedWhen}>{copy.when(plainDay(consulted.date), technician)}</p>
      {product !== undefined && <p>{copy.recommends(technician, product.name)}</p>}
      {!held && <BookNext className={styles.book} offerOther={false} />}
      <ServiceOwnPatch />
    </section>
  );
}

/**
 * Nothing booked yet: a consultation, in the app where the client books one themselves, else on the public site; or
 * their own patch serviced.
 */
function NothingBooked({ me, offline }: { me: Me; offline: boolean }) {
  return (
    <section className={typeLook("secondary", styles.nothing)}>
      <h2 className={styles.nothingTitle}>{home.nothing.title}</h2>
      {me.booking.self_serve_kinds.includes("consultation") || offline ? (
        <BookButton type="consultation" className={styles.book} label={home.nothing.book} message={messages.book} />
      ) : (
        <ButtonLink variant="primary" size="action" className={styles.book} href={BOOKING_URL[import.meta.env.MM_ENV]}>
          {home.nothing.book}
        </ButtonLink>
      )}
      <ServiceOwnPatch />
    </section>
  );
}
