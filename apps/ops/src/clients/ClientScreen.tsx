// One client's page: their initials, name, badges and facts in the head, with Call, WhatsApp and Book a visit; what
// waits for them on Tasks; a tab each from visits to history; and their figures, address, notes and Care person at the
// right (./ClientAside.tsx). The record is read once for the page, so moving between tabs costs no request; an erased
// client's page keeps only their visits and money (Erase.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { FoundUs } from "./FoundUs.tsx";
import { LeadStages } from "./LeadStages.tsx";
import { SiteUse } from "./SiteUse.tsx";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { BRAND_MARKS } from "@maneman/brand/icons";
import { PageTitle } from "@maneman/ui/PageHeader";
import { NamedSteps } from "@maneman/ui/Progress";
import { Stack } from "@maneman/ui/Layout";
import { Tabs, TAB, TAB_COUNT } from "@maneman/ui/Tabs";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { failedRequestId, useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { fullDate, indiaDate, shortMonth, todayInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { hasNumber } from "@rules/lib/has-number.ts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, isErased, type ClientInvite, type ClientRecord } from "../api.ts";
import { ClientChat, useCarePerson } from "../care/index.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { PageActions, PageAside, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { clients } from "../content.ts";
import { rememberClient } from "../lib/client-search.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { phoneWords } from "../lib/phone.ts";
import { clientPath, type ClientTab } from "../route.ts";
import shared from "./clients.module.css";
import styles from "./client-screen.module.css";
import { useBookVisit, type Booking } from "./BookOne.tsx";
import { ClientAside } from "./ClientAside.tsx";
import { ClientPackage } from "./ClientPackage.tsx";
import { Consents } from "./Consents.tsx";
import { Erased, ErasedRecord, NoClient } from "./Erase.tsx";
import { History } from "./History.tsx";
import { Invite, type InviteNews } from "./Invite.tsx";
import { OpenTasks } from "./OpenTasks.tsx";
import { Payments } from "./Payments.tsx";
import { Photos, usePhotos } from "./Photos.tsx";
import { Pieces } from "./Pieces.tsx";
import { Visits } from "./Visits.tsx";
import { STAGES, STAGE_TONES } from "./client-states.ts";

type Credits = ClientRecord["credits"];
type Address = ClientRecord["address"];

/** The invite the attach form last answered, and what it found, which stand over the record read on opening. */
interface Attached {
  readonly invite: ClientInvite;
  readonly news: InviteNews;
}

/** Since when they have been a client, or a lead; nothing for someone marked not a client. */
function sinceOf(record: ClientRecord): readonly string[] {
  if (record.not_a_client) return [];
  if (record.lead !== null) return [clients.head.leadSince(fullDate(indiaDate(record.lead.since)))];
  return [clients.head.since(shortMonth(indiaDate(record.known_since).slice(0, 7)))];
}

/**
 * The head's badges and facts: where they stand, a replacement past its day; their number, city, since, package and
 * Care person, once read.
 */
function headOf(record: ClientRecord, care: string | null): RecordHead {
  const due = record.history.replacement_due;
  const mobile = phoneWords(record.mobile);
  const late = due !== null && due.on < todayInIndia(apiNow());
  return {
    badges: [
      record.not_a_client
        ? { words: clients.notAClient, tone: "neutral" as const }
        : { words: clients.stages[record.stage], tone: STAGE_TONES[record.stage] },
      ...(late ? [{ words: clients.head.replacementLate, tone: "error" as const }] : []),
    ],
    facts: [
      // The number, or that there is none, stands for a name they have not given, so it is not said twice.
      ...(markOf(record.name) === "" || record.name === mobile ? [] : [mobile]),
      ...(record.address === null ? [] : [record.address.city]),
      ...sinceOf(record),
      ...(record.package === null ? [] : [record.package.name]),
      ...(care === null ? [] : [clients.head.care(care)]),
    ],
  };
}

/** A chat with the client in WhatsApp, in a new tab; nothing where their number is someone else's now. */
function WhatsApp({ record }: { record: ClientRecord }) {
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

/** The client's name, badges and facts as the page's head, with Call, WhatsApp and Book a visit at its right. */
function Head({ record, booking }: { record: ClientRecord; booking: Booking }) {
  useRecordTitle(record.name);
  const care = useCarePerson(record.id, record.mobile);
  useRecordHead(useMemo(() => headOf(record, care), [record, care]));
  const mobile = phoneWords(record.mobile);
  return (
    <PageActions>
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

/** What a tab draws: from the record the page holds, or what it reads for itself. */
interface TabProps {
  readonly clientId: string;
  readonly tab: ClientTab;
  readonly record: ClientRecord;
  readonly booking: Booking;
  readonly credits: Credits;
  readonly onCredits: (credits: Credits) => void;
  readonly attached: Attached | null;
  readonly onAttached: (attached: Attached) => void;
  readonly onChanged: () => void;
  readonly onErased: () => void;
  readonly photos: ReturnType<typeof usePhotos>;
}

function Tab(props: TabProps) {
  const { clientId, tab, record } = props;
  if (tab === "visits") return <Visits record={record} booking={props.booking} onChanged={props.onChanged} />;
  if (tab === "pieces")
    return (
      <>
        <Pieces clientId={clientId} />
        <ClientPackage clientId={clientId} record={record} onChanged={props.onChanged} />
      </>
    );
  if (tab === "payments")
    return (
      <Payments
        clientId={clientId}
        payments={record.payments}
        links={record.payment_links}
        invoices={record.invoices}
        credits={props.credits}
        onCredits={props.onCredits}
      />
    );
  if (tab === "messages")
    return <ClientChat clientId={clientId} mobile={record.mobile} none={<WhatsApp record={record} />} />;
  if (tab === "referrals")
    return (
      <>
        <FoundUs clientId={clientId} name={record.name} />
        <LeadStages clientId={clientId} reasons={record.lost_reasons} />
        <Invite
          clientId={clientId}
          invite={props.attached?.invite ?? record.invite}
          news={props.attached?.news ?? null}
          onInvite={(invite, news) => {
            props.onAttached({ invite, news });
          }}
        />
        {/* Last: it waits on PostHog, so nothing above it moves when it lands. */}
        <SiteUse clientId={clientId} />
      </>
    );
  if (tab === "consents") return <Consents clientId={clientId} name={record.name} onErased={props.onErased} />;
  if (tab === "history") return <History clientId={clientId} history={record.history} />;
  return <Photos photos={props.photos} name={record.name} />;
}

/** The tabs, one row that scrolls on a phone, and the tab chosen beneath, its panel unheaded where it is titled so. */
function TabBody(props: TabProps) {
  const label = clients.tabs.find((each) => each.tab === props.tab)?.label ?? null;
  // The visits the Visits tab lists, to come and gone.
  const counts: Partial<Record<ClientTab, number>> = {
    visits: props.record.visits.upcoming.length + props.record.visits.past.length,
  };
  return (
    <div className={styles.main}>
      <div className={styles.tabsRoom}>
        <Tabs label={props.record.name} className={styles.tabs}>
          {clients.tabs.map((each) => (
            <OpsLink
              key={each.tab}
              className={TAB}
              to={clientPath(props.clientId, each.tab)}
              current={each.tab === props.tab}
            >
              {each.label}
              {counts[each.tab] !== undefined && <span className={TAB_COUNT}>{counts[each.tab]}</span>}
            </OpsLink>
          ))}
        </Tabs>
      </div>
      <PageTitle.Provider value={label}>
        <Stack>
          <Tab {...props} />
        </Stack>
      </PageTitle.Provider>
    </div>
  );
}

function ClientPage({
  clientId,
  tab,
  record: read,
  retry,
  photos,
  onErased,
}: {
  clientId: string;
  tab: ClientTab;
  record: ClientRecord;
  retry: () => void;
  photos: ReturnType<typeof usePhotos>;
  onErased: () => void;
}) {
  // What the credit form last answered, which stands over the record read when the page opened.
  const [adjusted, setAdjusted] = useState<{ credits: Credits } | null>(null);
  const [attached, setAttached] = useState<Attached | null>(null);
  // An address a client gave on the phone, saved on this page, which stands over the one read on opening.
  const [given, setGiven] = useState<{ address: NonNullable<Address> } | null>(null);
  const booking = useBookVisit(clientId, read, retry);
  // Named by their number all over the page where they have given no name.
  const record = useMemo(() => ({ ...read, name: calledOf(read.name, read.mobile) }), [read]);
  const credits = adjusted === null ? record.credits : adjusted.credits;
  return (
    <div className={shared.client}>
      <Head record={record} booking={booking} />
      {!record.not_a_client && (
        <NamedSteps
          names={STAGES.map((stage) => clients.journey.steps[stage])}
          reached={STAGES.indexOf(record.stage)}
          label={clients.journey.label}
        />
      )}
      {booking.panel}
      <OpenTasks clientId={clientId} name={record.name} />
      <TabBody
        clientId={clientId}
        tab={tab}
        record={record}
        booking={booking}
        credits={credits}
        onCredits={(next) => {
          setAdjusted({ credits: next });
        }}
        attached={attached}
        onAttached={setAttached}
        onChanged={retry}
        onErased={onErased}
        photos={photos}
      />
      <PageAside>
        <ClientAside
          clientId={clientId}
          record={record}
          credits={credits}
          address={given?.address ?? record.address}
          onAddress={(address) => {
            setGiven({ address });
          }}
        />
      </PageAside>
    </div>
  );
}

export function ClientScreen({ clientId, tab }: { clientId: string; tab: ClientTab }) {
  const load = useCallback(() => api.client(clientId), [clientId]);
  const [loaded, retry] = useLoad(load);
  const photos = usePhotos(clientId);
  const [erasedId, setErasedId] = useState<string | null>(null);
  // Offered again on the Clients page, for the rest of the session.
  const opened = loaded.state === "loaded" && !isErased(loaded.value) ? loaded.value : null;
  const openedName = opened === null ? null : calledOf(opened.name, opened.mobile);
  const openedStage = opened?.stage ?? null;
  const notAClient = opened?.not_a_client ?? false;
  useEffect(() => {
    if (openedName !== null && openedStage !== null)
      rememberClient({ id: clientId, name: openedName, stage: openedStage, notAClient });
  }, [clientId, openedName, openedStage, notAClient]);

  if (erasedId === clientId) return <Erased />;
  return whenLoaded(loaded, {
    loading: <PanelLoading />,
    failed:
      loaded.state === "failed" && loaded.notFound ? (
        <NoClient />
      ) : (
        <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />
      ),
    loaded: (record) =>
      isErased(record) ? (
        <ErasedRecord record={record} onChanged={retry} />
      ) : (
        <ClientPage
          clientId={clientId}
          tab={tab}
          record={record}
          retry={retry}
          photos={photos}
          onErased={() => {
            setErasedId(clientId);
          }}
        />
      ),
  });
}
