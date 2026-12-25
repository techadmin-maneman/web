// The landing's confirmations: the consultation booked (or asked for, while self-serve booking is off),
// the number on a waitlist, and the invite that has expired for this friend. The booked one restates the day and
// window picked, the details go to the number on WhatsApp, and the client app shows them once its owner signs in.
// It also says whether the discount code sent with it stands (ADR 0108). Every booking proves its number with a
// WhatsApp code first, so a number we know that had nothing booked is told why on the same screen (ADR 0285).
// Booked, it is a navy screen of its own, its one filled button the gold "Open the app"; on the list, it stays in the
// flow's frame on white (ADR 0265). What a booking asks before its visit is a line of its own on it, and the thanks for
// it once sent (docs/decisions/0395-the-questions-once-booked.md).

import { clockOf, clockRange, indiaClock, indiaTimeOf } from "@maneman/web-kit/dates";
import { ButtonLink } from "@maneman/ui/Button";
import { messageLook } from "@maneman/ui/InlineMessage";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { ICONS } from "@maneman/brand/icons";
import { keptWhole, plainSpaces } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { TextLink } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { WHATSAPP_NUMBER, whatsappChat } from "@maneman/web-kit/whatsapp";
import { LegalLinks } from "../LegalLinks.tsx";
import { googleCalendarLink, icsHref, type CalendarEntry } from "@rules/lib/calendar.ts";
import { windowSpan } from "@rules/config/scheduling.ts";
import { timeRange, UNBROKEN } from "@rules/lib/time-range.ts";
import { referral } from "../../content/referral.ts";
import { call } from "../../content/site.ts";
import type { Consultation, NotBooked, ReferralReward } from "../../lib/api.ts";
import { clientAppOrigin } from "../../lib/app-link.ts";
import { openTheApp } from "../../lib/app-sign-in.ts";
import { ENVIRONMENT } from "../../lib/build.ts";
import { longDay } from "../../lib/dates.ts";
import { fill } from "../../lib/text.ts";
import { Icon } from "@maneman/ui/Icon";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./done.module.css";
import shared from "./Invite.module.css";
import type { Answered, Booking, Listing } from "./outcomes.ts";
import { QUESTIONS_LINE } from "./usePageFlow.ts";

type HeadingRef = { current: HTMLHeadingElement | null };

type StandingCode = NonNullable<Consultation["discount_code"]>;

/** C4's "Code expired" frame, without "Book anyway": it shows once the booking has been made. */
function Expired(props: { reward: ReferralReward | null }) {
  const { expired } = referral;
  return (
    <div class={styles.expired}>
      <div class={typeLook("secondary", classes(strong, styles.label))}>{expired.label}</div>
      <h2 class={typeLook("section", styles.expiredTitle)}>{expired.title}</h2>
      <p class={typeLook("secondary", styles.expiredBody)}>{expired.body(props.reward)}</p>
    </div>
  );
}

/** A click as both Preact and the shared link hand it over. */
interface Click {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

const isPlain = (click: Click): boolean =>
  click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey;

/**
 * Opens the app signed in, or its sign-in with the number filled in. The number is added only as the link is followed,
 * so no analytics tag that reads the page's links ever sees it. A click asking for a new tab opens the plain sign-in.
 */
function OpenApp(props: { app: string; mobile: string }) {
  const [busy, once] = useOneAtATime();
  return (
    <ButtonLink
      variant="goldOnNavy"
      size="action"
      href={props.app}
      aria-busy={busy}
      onClick={(event) => {
        if (!isPlain(event)) return;
        event.preventDefault();
        void once(() => openTheApp(props.app, props.mobile));
      }}
    >
      {referral.booked.app}
    </ButtonLink>
  );
}

/** What a code takes off the hair system's price, before GST: "Rs. 1,000 off", or "10% off, up to Rs. 2,000". */
function offOf(standing: StandingCode): string {
  const words = referral.booked.code;
  if (standing.kind === "amount") return fill(words.amountOff, { amount: rupees(standing.value) });
  const percent = String(standing.value);
  if (standing.cap === null) return fill(words.percentOff, { percent });
  return fill(words.percentOffCapped, { percent, cap: rupees(standing.cap) });
}

/** What the confirmation says of the code sent: what it takes off when they pay, or that the booking stands without. */
function codeNote(booking: Booking): string | null {
  if (booking.code === null) return null;
  const standing = "discount_code" in booking.result ? booking.result.discount_code : null;
  const words = referral.booked.code;
  if (standing === null) return fill(words.notApplied, { code: booking.code.toUpperCase() });
  return keptWhole(fill(words.applied, { code: standing.code, off: offOf(standing) }));
}

/** When a visit is: its start and the end of its arrival window, or the window it was booked in. */
type Arriving = Pick<Answered, "hours" | "starts_at" | "arrives_by">;

const endsOf = ({ hours, starts_at: start, arrives_by: last }: Arriving): readonly [string, string] =>
  start === null || last === null ? [hours.start, hours.end] : [indiaTimeOf(start), indiaTimeOf(last)];

/**
 * When the visit is: from its start to the end of its arrival window, "11:30 am–12:00 pm"
 * (docs/decisions/0210-booking-by-start-time.md); or, for a booking made by window, the window's hours that day, "12:00–4:00 pm".
 */
function hoursOf(result: Arriving): string {
  if (result.starts_at !== null && result.arrives_by === null) return keptWhole(clockOf(result.starts_at));
  return keptWhole(clockRange(...endsOf(result), "dash"));
}

/** The same in the calendar's entry, as the messages about the visit write it: "11:30 am–12 noon". */
function calendarHours(result: Arriving): string {
  if (result.starts_at !== null && result.arrives_by === null) return indiaClock(result.starts_at);
  return timeRange(...endsOf(result));
}

/** Google's link, and the .ics file for every other calendar, holding the window booked. */
function AddToCalendar(props: { result: Answered; ready: string }) {
  const { calendar } = referral.booked;
  const { result } = props;
  const entry: CalendarEntry = {
    title: result.one_visit ? calendar.title.oneVisit : calendar.title.consultation,
    ...windowSpan(result.date, result.hours),
    ...(result.starts_at === null ? {} : { start: new Date(result.starts_at) }),
    details: plainSpaces(fill(calendar.details, { hours: calendarHours(result), ready: props.ready })),
    uid: `${result.date}-${result.window}@maneman.in`,
  };
  return (
    <div class={styles.calendar}>
      <p class={typeLook("caption", classes(strong, styles.calendarLabel))}>{calendar.label}</p>
      <div class={styles.calendarLinks}>
        <ButtonLink
          variant="outlineOnNavy"
          size="small"
          href={googleCalendarLink(entry)}
          target="_blank"
          rel="noopener"
        >
          {calendar.google}
        </ButtonLink>
        <ButtonLink variant="outlineOnNavy" size="small" href={icsHref(entry, new Date())} download={calendar.fileName}>
          {calendar.file}
        </ButtonLink>
      </div>
    </div>
  );
}

/** What the confirmation's ink block says: the day and window once booked, or that we will fix the hour. */
function headlineOf(result: Answered): { label: string; title: string; body: string } {
  if (result.state === "requested") return referral.requested;
  const { booked } = referral;
  const title = keptWhole(fill(booked.when, { day: longDay(result.date), hours: hoursOf(result) }));
  return { label: booked.label, title, body: booked.body };
}

/**
 * A number we know that the form booked nothing for: why, on the same ink screen, with no calendar and no day but
 * that of the visit it already has. An address we do not come to is answered with WhatsApp, the rest with the app.
 */
function Known(props: { booking: Booking; known: NotBooked; heading: HeadingRef }) {
  const { reason, consultation } = props.known;
  const { plan, mobile } = props.booking;
  const words = referral.known[plan === "own_patch" && reason === "consultation_exists" ? "service_exists" : reason];
  const title =
    consultation === null
      ? words.title
      : keptWhole(fill(referral.booked.when, { day: longDay(consultation.date), hours: hoursOf(consultation) }));
  const app = clientAppOrigin(ENVIRONMENT);
  const toWhatsapp = reason === "address_not_served";
  return (
    <section class={styles.booked}>
      <div class={`${styles.panel} on-ink`} data-ground="ink">
        <div class={styles.body}>
          <div class={typeLook("secondary", classes(strong, styles.label))}>{words.label}</div>
          <h1 ref={props.heading} tabIndex={-1} class={styles.title}>
            {title}
          </h1>
          <p class={typeLook("secondary", styles.line)}>{words.body}</p>
          <LegalLinks alone={styles.legal} onInk />
        </div>
        <div class={styles.actions}>
          {toWhatsapp && (
            <ButtonLink
              variant="goldOnNavy"
              size="action"
              href={whatsappChat(WHATSAPP_NUMBER)}
              target="_blank"
              rel="noopener"
            >
              {referral.known.whatsapp}
            </ButtonLink>
          )}
          {toWhatsapp && (
            <ButtonLink variant="outlineOnNavy" size="action" narrow className={styles.call} href={call.href}>
              {referral.known.call}
            </ButtonLink>
          )}
          {!toWhatsapp && app !== null && <OpenApp app={app} mobile={mobile} />}
          <ButtonLink variant="outlineOnNavy" size="action" className={styles.backWide} href="/">
            {referral.booked.back}
          </ButtonLink>
          {(toWhatsapp || app !== null) && (
            <TextLink tone="ink" quiet className={typeLook("secondary", classes(strong, styles.backPhone))} href="/">
              {referral.booked.back}
            </TextLink>
          )}
        </div>
      </div>
    </section>
  );
}

/** A line's {mobile}, the visitor's own number, which is never in a recording of the page (site/src/lib/usage.ts). */
function TheirNumberIn(props: { line: string; mobile: string }) {
  const [before = "", after] = props.line.split("{mobile}");
  if (after === undefined) return <>{props.line}</>;
  return (
    <>
      {/* "+91" stays on the number's line. */}
      {before.replace(/ $/, UNBROKEN)}
      <span class={NOT_RECORDED}>{props.mobile}</span>
      {after}
    </>
  );
}

/** What a one visit booked is: paid by a link once fitted, or in the app before the fit. */
const oneVisitReady = (paysInApp: boolean): string =>
  paysInApp ? referral.booked.ready.oneVisitInApp : referral.booked.ready.oneVisit;

/** What the booking asks before the visit: the line that opens it, or the thanks once it is answered. */
export interface Asking {
  readonly answered: boolean;
  /** The answers did not send, and the visitor may have come back here before that was known. */
  readonly failed: boolean;
  readonly onAsk: () => void;
}

const FAILED = messageLook({ tone: "error", ground: "ink", ofRow: true });

function QuestionsLine({ answered, failed, onAsk }: Asking) {
  const words = referral.questions;
  return (
    <div aria-live="polite">
      {answered ? (
        <p id={QUESTIONS_LINE} tabIndex={-1} data-says-where="" class={typeLook("secondary", styles.thanks)}>
          {words.thanks}
        </p>
      ) : (
        <ListRows className={styles.asks}>
          <ListRow
            id={QUESTIONS_LINE}
            title={words.row}
            meta={failed ? <span class={FAILED}>{words.failed}</span> : words.rowMeta}
            chevron
            onClick={onAsk}
          />
        </ListRows>
      )}
    </div>
  );
}

export function Booked(props: {
  booking: Booking;
  reward: ReferralReward | null;
  heading: HeadingRef;
  /** Null where it asks nothing. */
  asking: Asking | null;
}) {
  const { result, mobile } = props.booking;
  if (result.state === "not_booked") return <Known booking={props.booking} known={result} heading={props.heading} />;
  const copy = headlineOf(result);
  const booked = result.state === "booked";
  const ready = result.one_visit ? oneVisitReady(props.booking.paysInApp) : referral.booked.ready.consultation;
  const credits = result.credits ? referral.booked.credits(props.reward) : null;
  const code = codeNote(props.booking);
  const app = clientAppOrigin(ENVIRONMENT);
  return (
    <section class={styles.booked}>
      <div class={`${styles.panel} on-ink`} data-ground="ink">
        <div class={styles.body}>
          <span class={styles.mark}>
            <Icon d={ICONS.tick} size="xl" />
          </span>
          <div class={typeLook("secondary", classes(strong, styles.label))}>{copy.label}</div>
          <h1 ref={props.heading} tabIndex={-1} class={styles.title}>
            {copy.title}
          </h1>
          <p class={typeLook("secondary", styles.line)}>
            <TheirNumberIn line={keptWhole(copy.body)} mobile={keptWhole(mobile)} />
          </p>
          {booked && <p class={typeLook("secondary", styles.line)}>{ready}</p>}
          {code !== null && <p class={typeLook("secondary", styles.line)}>{code}</p>}
          {credits !== null && <p class={typeLook("secondary", styles.line)}>{credits}</p>}
          {result.invite === "expired" && <Expired reward={props.reward} />}
          {props.asking !== null && <QuestionsLine {...props.asking} />}
          {booked && <AddToCalendar result={result} ready={ready} />}
          {app !== null && (
            <p class={`${typeLook("secondary", styles.line)} ${styles.appHint}`}>{referral.booked.appHint}</p>
          )}
          <LegalLinks alone={styles.legal} onInk />
        </div>
        <div class={styles.actions}>
          {app !== null && <OpenApp app={app} mobile={mobile} />}
          <ButtonLink variant="outlineOnNavy" size="action" className={styles.backWide} href="/">
            {referral.booked.back}
          </ButtonLink>
          {/* A phone's way back beneath the gold, in words, as the board draws it. */}
          {app !== null && (
            <TextLink tone="ink" quiet className={typeLook("secondary", classes(strong, styles.backPhone))} href="/">
              {referral.booked.back}
            </TextLink>
          )}
        </div>
      </div>
    </section>
  );
}

export function Listed(props: {
  listing: Listing;
  name: string | null;
  reward: ReferralReward | null;
  heading: HeadingRef;
}) {
  const { listed } = referral;
  const { area, credits, invite, pincode, alerted } = props.listing;
  const lines = [
    ...(alerted ? [fill(listed.alerted, { pincode })] : []),
    ...(credits
      ? [
          props.name === null
            ? fill(listed.credits, { pincode })
            : fill(listed.creditsFrom, { name: props.name, pincode }),
        ]
      : []),
  ];
  return (
    <div class={styles.listed}>
      <span class={`${styles.mark} ${styles.markNavy}`}>
        <Icon d={ICONS.tick} size="xl" />
      </span>
      <div class={typeLook("secondary", classes(strong, styles.label))}>{listed.label}</div>
      <h1 ref={props.heading} tabIndex={-1} class={`${styles.listedTitle} ${NOT_RECORDED}`}>
        {area === null ? listed.titleUnknown : fill(listed.title, { area })}
      </h1>
      {lines.length > 0 && <p class={`${styles.listedBody} ${NOT_RECORDED}`}>{lines.join(" ")}</p>}
      {invite === "expired" && <Expired reward={props.reward} />}
      <div class={`${shared.send} ${styles.listedActions}`}>
        <ButtonLink variant="primary" size="action" href="/try">
          {listed.tryOn}
        </ButtonLink>
        <ButtonLink variant="outline" size="action" href="/">
          {listed.back}
        </ButtonLink>
      </div>
    </div>
  );
}
