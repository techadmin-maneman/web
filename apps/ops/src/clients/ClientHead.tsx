// The head of a client's page: who they are, where they stand and since when, and at its right what is done with them,
// Edit, Call, WhatsApp and Book a visit.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { BRAND_MARKS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Notice } from "@maneman/ui/Notice";
import { apiNow } from "@maneman/web-kit/clock";
import { fullDate, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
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
import { STAGE_TONES } from "../lib/client-states.ts";
import { phoneWords } from "../lib/phone.ts";
import { clientPath } from "../route.ts";
import type { Booking } from "./BookOne.tsx";

/**
 * The day they first booked, or, until they do, the day they became a lead: their record's first, where nothing else
 * says. Nothing for someone marked not a client.
 */
function sinceOf(record: ClientRecord): readonly string[] {
  if (record.not_a_client) return [];
  if (record.client_since !== null) return [clients.head.since(fullDate(indiaDate(record.client_since)))];
  return [clients.head.leadSince(fullDate(indiaDate(record.lead?.since ?? record.known_since)))];
}

/**
 * The head's badges and facts: where they stand, a replacement past its day; their numbers, city, since, package and
 * Care person, or a lead's owner, once read.
 */
function headOf(record: ClientRecord, care: ReturnType<typeof useCarePerson>): RecordHead {
  const due = record.history.replacement_due;
  const mobile = phoneWords(record.mobile);
  const late = due !== null && due.on < todayInIndia(apiNow());
  return {
    badges: [
      record.not_a_client
        ? { words: clients.notAClient, tone: "neutral" as const }
        : { words: clients.stages[record.stage], tone: STAGE_TONES[record.stage] },
      ...(late ? [{ words: clients.head.replacementLate, tone: "error" as const }] : []),
      ...(record.number_checked ? [] : [{ words: clients.head.numberUnchecked, tone: "warning" as const }]),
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

/**
 * A link's words with its first two and its last two kept together ("Open Devansh Kohli" whole), so neither "Open" nor a
 * surname stands alone on a line, while a long name may still break between its middle words.
 */
const joinedEnds = (words: string): string => words.replace(/ /, "\u00a0").replace(/ (?=\S+$)/, "\u00a0");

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
      <OpsLink to={clientPath(other.id, "follow-up")} className={textLinkLook({ inline: true })}>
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
      variant="outline"
      size="small"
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

/** The client's name, badges and facts as the page's head, with Edit, Call, WhatsApp and Book a visit at its right. */
export function ClientHead({ record, booking, edit }: { record: ClientRecord; booking: Booking; edit: ReactNode }) {
  useRecordTitle(record.name);
  const care = useCarePerson(record.id);
  useRecordHead(useMemo(() => headOf(record, care), [record, care]));
  const mobile = phoneWords(record.mobile);
  return (
    <PageActions>
      {edit}
      {hasNumber(record.mobile) && (
        <ButtonLink
          variant="outline"
          size="small"
          href={`tel:${record.mobile}`}
          aria-label={clients.callLabel(record.name, mobile)}
          icon={ACTION_ICONS.phone}
        >
          {clients.head.call}
        </ButtonLink>
      )}
      <WhatsApp record={record} />
      {booking.mayBook && (
        <Button
          icon={ACTION_ICONS.calendarPlus}
          variant="primary"
          size="small"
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
