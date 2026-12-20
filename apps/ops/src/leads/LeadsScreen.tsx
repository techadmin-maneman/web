// Leads (docs/decisions/0413-leads-for-growth.md): everyone who reached us and was never fitted, the next to contact
// first, each with what was last said and the way to log the next contact. Narrowed by where they stand, and by city,
// source, owner, patch, follow-up and the day they joined, all kept in the address; searched by name or number.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { SearchInput } from "@maneman/ui/SearchInput";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toast } from "@maneman/ui/Toast";
import { focusIfLost } from "@maneman/ui/arrival";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { CallLead, CallTakenLine, type CallTaken } from "../clients/index.ts";
import { leads as copy } from "../content/leads.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useCity } from "../lib/city.ts";
import { searchable } from "../lib/clients-found.ts";
import { filtersOn, ListNarrowing } from "../lib/ListNarrowing.tsx";
import { ListPages, useListPages } from "../lib/list-pages.tsx";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { LeadFilters, LeadSteps } from "./LeadFilters.tsx";
import { LostRows, OpenRows, PhoneRows } from "./LeadRows.tsx";
import { OwnPatchRows } from "./OwnPatchRows.tsx";
import { keepLeadQuery, leadQueryOf, type LeadQuery } from "./leads-asked.ts";
import { leadsApi, type Lead, type LeadFind, type LeadsFound } from "./leads-api.ts";
import { LogContact } from "./LogContact.tsx";

/** How many the API lists a page (src/domain/leads/lead-list.ts). */
const LEADS_PER_PAGE = 50;

/** A new lead is called within minutes, so a list left open shows it as one comes. */
const READ_EVERY_MS = 60_000;

/** A pause in typing long enough to search. */
const FIND_AFTER_MS = 300;

/** The words to search by, once the typing rests and they are enough to find by. */
function useSearched(text: string): string | null {
  const [searched, setSearched] = useState<string | null>(null);
  useEffect(() => {
    const words = searchable(text) ? text.trim() : null;
    const timer = setTimeout(
      () => {
        setSearched(words);
      },
      words === null ? 0 : FIND_AFTER_MS,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [text]);
  return searched;
}

/** The list as it was last read, kept while it is read again, so its counts and filters stand still. */
function useLastFound(found: LeadsFound | null): LeadsFound | null {
  const [kept, setKept] = useState(found);
  if (found !== null && found !== kept) setKept(found);
  return found ?? kept;
}

/** What an empty list says: that there are none at all, none open, or none that match. */
function emptyWords(found: LeadsFound, narrowed: boolean): string {
  if (narrowed) return copy.none;
  return found.counts.open + found.counts.lost === 0 ? copy.noneYet : copy.noneOpen;
}

function Rows(props: {
  readonly found: LeadsFound;
  readonly query: LeadQuery;
  readonly narrowed: boolean;
  readonly onLog: (lead: Lead) => void;
  readonly onReopened: () => void;
}) {
  const { found, query } = props;
  const phone = useIsPhone();
  if (found.leads.length === 0) {
    const narrowed = props.narrowed || (query.step !== undefined && found.counts.open + found.counts.lost > 0);
    return (
      <EmptyState
        look="panel"
        {...(narrowed ? { icon: ACTION_ICONS.search } : {})}
        line={emptyWords(found, narrowed)}
      />
    );
  }
  const own = query.patch === "wears";
  if (phone) return <PhoneRows leads={found.leads} own={own} />;
  if (query.step === "lost") return <LostRows leads={found.leads} onReopened={props.onReopened} />;
  if (own) return <OwnPatchRows leads={found.leads} onLog={props.onLog} />;
  return <OpenRows leads={found.leads} onLog={props.onLog} />;
}

/** The list for what it is narrowed to, read again as it stands open. */
function useLeads(query: LeadQuery, city: string | null, searched: string | null) {
  // A search looks over the whole list, whatever page it was on.
  const { cursor, ...narrowed } = query;
  const asked: LeadFind = {
    ...narrowed,
    ...(city === null ? {} : { city }),
    ...(searched === null ? { ...(cursor === undefined ? {} : { cursor }) } : { text: searched }),
  };
  const key = JSON.stringify(asked);
  return useLiveLoad(
    useCallback(() => leadsApi.find(JSON.parse(key) as LeadFind), [key]),
    READ_EVERY_MS,
    `leads ${key}`,
  );
}

export function LeadsScreen() {
  const { city } = useCity();
  const first = useRef(city);
  // Another city chosen in the header is another list, from its first page.
  return <CityLeads key={city ?? ""} city={city} paged={city === first.current} />;
}

/**
 * Where the keyboard lands once a row is acted on: the list is read again, perhaps without that row or its button, and
 * its heading takes the focus left on nothing. `act` is called as the row is acted on.
 */
function useLanding(loaded: unknown) {
  const heading = useRef<HTMLHeadingElement>(null);
  const actedOn = useRef<unknown>(null);
  useEffect(() => {
    if (actedOn.current === null || actedOn.current === loaded) return;
    actedOn.current = null;
    focusIfLost(heading.current, { preventScroll: true });
  }, [loaded]);
  return {
    heading,
    act: () => {
      actedOn.current = loaded;
    },
  };
}

/** The list's panel: its rows and pages, or that it is being read, or could not be. */
function ListPanel(props: {
  readonly list: ReturnType<typeof useLeads>;
  readonly pages: ReturnType<typeof useListPages<LeadQuery>>;
  /** Whether a name or a number is searched for, over every page. */
  readonly searching: boolean;
  readonly onLog: (lead: Lead) => void;
  readonly onReopened: () => void;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { pages, searching } = props;
  const { loaded, retry } = props.list;
  const { query } = pages;
  return (
    <Panel titleId="leads" title={copy.title} headingRef={props.headingRef}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <>
          <Rows
            found={loaded.value}
            query={query}
            narrowed={searching || filtersOn(query, "step") > 0}
            onLog={props.onLog}
            onReopened={props.onReopened}
          />
          {!searching && (
            <ListPages
              pages={pages}
              nextCursor={loaded.value.next_cursor}
              shown={{
                rows: loaded.value.leads.length,
                perPage: LEADS_PER_PAGE,
                total: loaded.value.counts[query.step ?? "open"],
              }}
            />
          )}
        </>
      )}
    </Panel>
  );
}

function CityLeads({ city, paged }: { readonly city: string | null; readonly paged: boolean }) {
  const pages = useListPages(() => {
    const opening = leadQueryOf(location.search, paged);
    if (!paged) keepLeadQuery(opening);
    return opening;
  }, keepLeadQuery);
  const { query } = pages;
  const [text, setText] = useState("");
  const searched = useSearched(text);
  const [logging, setLogging] = useState<Lead | null>(null);
  const [taken, setTaken] = useState<CallTaken | null>(null);
  const [said, say] = useSaid();
  const list = useLeads(query, city, searched);
  const found = useLastFound(list.loaded.state === "loaded" ? list.loaded.value : null);
  const { heading, act } = useLanding(list.loaded);
  useHeaderSub(found === null ? undefined : copy.sub(found.counts.open, found.due));
  const acted = (what: string) => {
    say(what);
    act();
  };
  return (
    <>
      <PageActions>
        <CallLead onTaken={setTaken} />
      </PageActions>
      {taken !== null && <CallTakenLine taken={taken} />}
      <ListNarrowing
        label={copy.narrow}
        findLabel={copy.find}
        search={<SearchInput label={copy.search} maxLength={60} value={text} onChange={setText} />}
        views={<LeadSteps query={query} found={found} onQuery={pages.change} />}
        filters={<LeadFilters query={query} found={found} onQuery={pages.change} />}
        on={filtersOn(query, "step")}
      />
      <ListPanel
        list={list}
        pages={pages}
        searching={searched !== null}
        headingRef={heading}
        onLog={(lead) => {
          say(null);
          setLogging(lead);
        }}
        onReopened={() => {
          acted(copy.lost.reopened);
        }}
      />
      {logging !== null && found !== null && (
        <LogContact
          key={logging.id}
          lead={logging}
          choices={found.choices}
          onSaved={() => {
            setLogging(null);
            acted(copy.log.saved);
          }}
          onClose={() => {
            setLogging(null);
          }}
        />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </>
  );
}
