// One client's page: who they are and what to do with them in the head, a tab each from visits to history, and their
// figures, address, notes and Care person at the right (./ClientAside.tsx). The record is read once for all the tabs. An
// erased client's page keeps only their visits and money (Erase.tsx); that of a record merged into another opens the
// client it was merged into (docs/decisions/0397-merging-two-clients.md).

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
import { Toast } from "@maneman/ui/Toast";
import { focusIfLost } from "@maneman/ui/arrival";
import { redirect } from "@maneman/ui/router";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { failedRequestId, useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { fullDate, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { hasNumber } from "@rules/lib/has-number.ts";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, isErased, type ClientInvite, type ClientRecord } from "../api.ts";
import { ClientChat, useCarePerson } from "../care/index.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { PageActions, PageAside, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { clients } from "../content.ts";
import { clientEdit } from "../content/client-edit.ts";
import { forgetClient, rememberClient } from "../lib/client-search.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { phoneWords } from "../lib/phone.ts";
import { clientPath, type ClientTab } from "../route.ts";
import shared from "./clients.module.css";
import styles from "./client-screen.module.css";
import { useBookVisit, type Booking } from "./BookOne.tsx";
import { ClientAside } from "./ClientAside.tsx";
import { ClientPackage } from "./ClientPackage.tsx";
import { Consents } from "./Consents.tsx";
import { EditClient } from "./EditClient.tsx";
import { Erased, ErasedRecord, NoClient } from "./Erase.tsx";
import { History } from "./History.tsx";
import { Invite, type InviteNews } from "./Invite.tsx";
import { forgetMerged, justMergedInto, rememberMerged } from "./just-merged.ts";
import type { Merged } from "./MergeClients.tsx";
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
      ...record.second_numbers.map((number) => clients.head.second(phoneWords(number))),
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

/** The client's name, badges and facts as the page's head, with Edit, Call, WhatsApp and Book a visit at its right. */
function Head({ record, booking, edit }: { record: ClientRecord; booking: Booking; edit: ReactNode }) {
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
  if (tab === "messages") return <ClientChat clientId={clientId} none={<WhatsApp record={record} />} />;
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

/** Their name, or the second numbers left them, as "Edit client" answered over the record read. */
interface Edited {
  readonly name?: string;
  readonly second_numbers?: readonly string[];
  readonly over?: ClientRecord;
}

/** The client's record under the name they go by, and that name; offered again on the Clients page while signed in. */
function useEdited(clientId: string, read: ClientRecord) {
  // What was changed on this page, until the record read again holds it.
  const [edited, setEdited] = useState<Edited>({});
  const edits = edited.over === read ? edited : {};
  const { name = read.name, second_numbers: numbers = read.second_numbers } = edits;
  // Named by their number all over the page where they have given no name.
  const record = useMemo(
    () => ({ ...read, name: calledOf(name, read.mobile), second_numbers: [...numbers] }),
    [read, name, numbers],
  );
  useEffect(() => {
    rememberClient({ id: clientId, name: record.name, stage: record.stage, notAClient: record.not_a_client });
  }, [clientId, record.name, record.stage, record.not_a_client]);
  const onEdited = (change: Omit<Edited, "over">) => {
    setEdited((was) => {
      const { second_numbers: before = read.second_numbers, ...rest } = was.over === read ? was : {};
      const left = change.second_numbers ?? before;
      // Two numbers taken off at once may be answered in either order: an answer only takes more away.
      return { ...rest, ...change, second_numbers: before.filter((each) => left.includes(each)), over: read };
    });
  };
  return { name, record, onEdited };
}

function ClientPage({
  clientId,
  tab,
  record: read,
  retry,
  photos,
  onErased,
  onMerged,
}: {
  clientId: string;
  tab: ClientTab;
  record: ClientRecord;
  retry: () => void;
  photos: ReturnType<typeof usePhotos>;
  onErased: () => void;
  onMerged: (merged: Merged) => void;
}) {
  // What the credit form last answered, which stands over the record read when the page opened.
  const [adjusted, setAdjusted] = useState<{ credits: Credits } | null>(null);
  const [attached, setAttached] = useState<Attached | null>(null);
  // An address a client gave on the phone, saved on this page, which stands over the one read on opening.
  const [given, setGiven] = useState<{ address: NonNullable<Address> } | null>(null);
  const booking = useBookVisit(clientId, read, retry);
  const { name, record, onEdited } = useEdited(clientId, read);
  const credits = adjusted === null ? record.credits : adjusted.credits;
  return (
    <div className={shared.client}>
      <Head
        record={record}
        booking={booking}
        edit={
          <EditClient
            client={{ id: clientId, name, mobile: read.mobile, secondNumbers: record.second_numbers }}
            onNamed={(saved) => {
              onEdited({ name: saved });
            }}
            onNumbers={(left) => {
              onEdited({ second_numbers: left });
            }}
            onMerged={onMerged}
          />
        }
      />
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

/**
 * What a merge leaves to do: the page read again whole where its record is the one kept, or the other's page opened in
 * its place; then the page that stands says so once, and takes the keyboard the drawer left.
 */
function useMerged(clientId: string, tab: ClientTab, isRead: boolean, readAgain: () => void) {
  const [merges, setMerges] = useState(() => (justMergedInto(clientId) ? 1 : 0));
  const [landing, setLanding] = useState(merges > 0);
  // Gone once the page is left: a merge answered after that moves nobody from the page they went to.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    forgetMerged();
    return () => {
      open.current = false;
    };
  }, []);
  useEffect(() => {
    if (!landing || !isRead) return;
    focusIfLost(document.querySelector("h1"), { preventScroll: true });
    setLanding(false);
  }, [landing, isRead]);
  const onMerged = ({ kept, gone }: Merged) => {
    forgetClient(gone);
    if (!open.current) return;
    if (kept !== clientId) {
      rememberMerged(kept);
      redirect(clientPath(kept, tab));
      return;
    }
    setMerges((count) => count + 1);
    setLanding(true);
    readAgain();
  };
  return { onMerged, said: merges > 0 && <Toast key={merges}>{clientEdit.merge.done}</Toast> };
}

export function ClientScreen({ clientId, tab }: { clientId: string; tab: ClientTab }) {
  const load = useCallback(() => api.client(clientId), [clientId]);
  const [loaded, retry] = useLoad(load);
  const photos = usePhotos(clientId);
  const [erasedId, setErasedId] = useState<string | null>(null);
  const isRead = loaded.state === "loaded" && !isErased(loaded.value);
  // Another's ID, where the one asked for was merged into them.
  const standing = loaded.state === "loaded" ? loaded.value.id : clientId;
  useEffect(() => {
    if (standing === clientId) return;
    forgetClient(clientId);
    redirect(clientPath(standing, tab));
  }, [clientId, standing, tab]);
  const { onMerged, said } = useMerged(clientId, tab, isRead, () => {
    photos.lock();
    retry();
  });

  if (erasedId === clientId) return <Erased />;
  if (standing !== clientId) return <PanelLoading />;
  return (
    <>
      {whenLoaded(loaded, {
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
              onMerged={onMerged}
            />
          ),
      })}
      {said}
    </>
  );
}
