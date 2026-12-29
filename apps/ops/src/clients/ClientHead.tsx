// The head of a client's page: who they are, where they stand and since when, and at its right what is done with them,
// Edit, Call, Log a call, WhatsApp and Book a visit.

import { VERBS } from "@maneman/brand/action-icons";
import { BRAND_MARKS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Notice } from "@maneman/ui/Notice";
import { apiNow } from "@maneman/web-kit/clock";
import { fullDate, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { joinedEnds } from "@maneman/web-kit/kept-whole";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { hasNumber } from "@rules/lib/has-number.ts";
import { useMemo, type ReactNode } from "react";
import type { ClientRecord } from "../api.ts";
import { useCarePerson } from "../care/index.ts";
import { clients } from "../content.ts";
import { PageActions, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { textLinkLook } from "@maneman/ui/TextLink";
import { OpsLink } from "../frame/Shell.tsx";
import { calledOf, markOf } from "../lib/called.ts";
import { stageWords } from "../lib/client-states.ts";
import { phoneWords } from "../lib/phone.ts";
import { personPath } from "../route.ts";
import type { Booking } from "./BookOne.tsx";
import { LogCall } from "./LogCall.tsx";
import styles from "./client-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

/**
 * The day they first booked, or, until they do, the day they became a lead: their record's first, where nothing else
 * says. Nothing for someone marked not a client.
 */
function sinceOf(record: ClientRecord): readonly string[] {
  if (record.not_a_client) return [];
  if (record.client_since !== null) return [clients.head.since(fullDate(indiaDate(record.client_since)))];
  return [clients.head.leadSince(fullDate(indiaDate(record.lead?.since ?? record.known_since)))];
}

const wearsTheirs = (record: ClientRecord): boolean => {
  const patch = record.current_patch?.patch ?? null;
  return patch !== null && patch.kind !== "none";
};

/**
 * The head's badges and facts: where they stand, another brand's hair patch, a replacement past its day; their numbers, city, since, package and
 * Care person, or a lead's owner, once read.
 */
function headOf(record: ClientRecord, care: ReturnType<typeof useCarePerson>): RecordHead {
  const due = record.history.replacement_due;
  const mobile = phoneWords(record.mobile);
  const late = due !== null && due.on < todayInIndia(apiNow());
  return {
    under: record.is_lead ? "leads" : "clients",
    badges: [
      record.not_a_client
        ? { words: clients.notAClient, tone: STATE_TONES.client.not_a_client }
        : { words: stageWords(record), tone: STATE_TONES.stage[record.stage] },
      ...(wearsTheirs(record) ? [{ words: clients.ownHairPatch, tone: STATE_TONES.client.own_patch }] : []),
      ...(late ? [{ words: clients.head.replacementLate, tone: STATE_TONES.client.replacement_late }] : []),
      ...(record.number_checked
        ? []
        : [{ words: clients.head.numberUnchecked, tone: STATE_TONES.client.number_unchecked }]),
    ],
    facts: [
      // The number, or that there is none, stands for a name they have not given, so it is not said twice.
      ...(markOf(record.name) === "" || record.name === mobile ? [] : [mobile]),
      ...record.second_numbers.map((number) => clients.head.second(phoneWords(number))),
      ...[record.city.name ?? record.address?.city ?? []].flat(),
      ...sinceOf(record),
      ...(record.package === null ? [] : [record.package.name]),
      ...(care === null ? [] : [care.isOwner ? clients.head.owner(care.name) : clients.head.care(care.name)]),
    ],
  };
}

/** Another record a mistyped number may have made of them, to open, where there is one (ADR 0419). */
export function SameAs({ record }: { record: ClientRecord }) {
  const other = record.same_as;
  if (other === null) return null;
  // One with no name yet goes by their number, which the line then says once.
  const called = calledOf(other.name, other.mobile);
  const number = phoneWords(other.mobile);
  return (
    <Notice tone="warning">
      {called === number ? clients.head.sameAsNumber(number) : clients.head.sameAs(called, number)}{" "}
      <OpsLink to={personPath(other.id)} className={textLinkLook({ inline: true, className: styles.sameAs })}>
        {joinedEnds(clients.head.openSameAs(called))}
      </OpsLink>
    </Notice>
  );
}

/** A chat with the client in WhatsApp, in a new tab; nothing where their number is someone else's now. */
export function WhatsApp({ record }: { record: ClientRecord }) {
  if (!hasNumber(record.mobile)) return null;
  return (
    <ButtonLink
      variant="secondary"
      href={whatsappChat(record.mobile)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={clients.whatsappLabel(record.name)}
      icon={BRAND_MARKS.whatsapp}
    >
      {clients.whatsapp}
    </ButtonLink>
  );
}

/** The client's name, badges and facts as the page's head, with Edit, Call, Log a call, WhatsApp and Book a visit at its right. */
export function ClientHead(props: {
  record: ClientRecord;
  booking: Booking;
  edit: ReactNode;
  /** Once a call is logged, which may have closed some of their tasks. */
  onLogged: () => void;
}) {
  const { record, booking, edit } = props;
  useRecordTitle(record.name);
  const care = useCarePerson(record.id);
  useRecordHead(useMemo(() => headOf(record, care), [record, care]));
  const mobile = phoneWords(record.mobile);
  return (
    <PageActions>
      {edit}
      {hasNumber(record.mobile) && (
        <ButtonLink
          variant="secondary"
          href={`tel:${record.mobile}`}
          aria-label={clients.callLabel(record.name, mobile)}
          icon={VERBS.call}
        >
          {clients.head.call}
        </ButtonLink>
      )}
      {/* A lead's contacts are logged on Follow-up, which asks when to call again. */}
      {hasNumber(record.mobile) && !record.is_lead && (
        <LogCall clientId={record.id} name={record.name} onLogged={props.onLogged} />
      )}
      <WhatsApp record={record} />
      {booking.mayBook && (
        <Button
          variant="primary"
          className={styles.book}
          onClick={(event) => {
            booking.open(event.currentTarget);
          }}
        >
          {clients.visits.book.open}
        </Button>
      )}
    </PageActions>
  );
}
