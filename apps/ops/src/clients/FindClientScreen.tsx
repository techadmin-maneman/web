// The way into a client's page: any part of a name, or four or more digits of a number, found as it is typed and sent
// in the body so a number stays out of URLs and logs (src/routes/ops/clients.ts). The search and its results are kept in the history entry, so
// Back finds them; before a search, the clients opened this session (lib/client-search.ts), then every client
// (./ClientList.tsx). A lead is in none of the three: they are on Leads (../leads/LeadsScreen.tsx) until they are fitted.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { textLinkLook } from "@maneman/ui/TextLink";
import { EmptyState } from "@maneman/ui/EmptyState";
import { SearchInput } from "@maneman/ui/SearchInput";
import { Badge } from "@maneman/ui/Badge";
import { Initials } from "@maneman/ui/Initials";
import { Card } from "@maneman/ui/Card";
import { errorText } from "@maneman/web-kit/refusal";
import { hasName } from "@rules/lib/person-name.ts";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, type ClientsFound } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clients } from "../content.ts";
import { keepSearch, keptSearch, recentClients, type KeptSearch } from "../lib/client-search.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { useMayCall } from "../lib/access.ts";
import { phoneWords } from "../lib/phone.ts";
import { mayFollow, personPath, redirect } from "../route.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { CallLead, CallTakenLine, type CallTaken } from "./CallLead.tsx";
import { ClientList } from "./ClientList.tsx";
import { leadsAskedFor } from "./clients-asked.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./clients.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { dayTime } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = clients.find;

/** A pause in typing long enough to search: the API is asked once a word is down, not at every key. */
const FIND_AFTER_MS = 300;

/** What the API takes: two letters of a name, or four digits of a number. */
const askable = (typed: string): boolean =>
  (typed.match(/\p{L}/gu) ?? []).length >= 2 || (typed.match(/\d/g) ?? []).length >= 4;

/** What the last search answered, with the words it was for, or why it did not. */
type Finding =
  | { readonly step: "idle" }
  | { readonly step: "finding" }
  | { readonly step: "found"; readonly text: string; readonly found: ClientsFound }
  | { readonly step: "failed"; readonly code: string };

function findingOf(kept: KeptSearch | null): Finding {
  const found = kept?.found ?? null;
  return kept === null || found === null ? { step: "idle" } : { step: "found", text: kept.text, found };
}

/** "Fitted · Next visit Sat 20 Sep, 10:30 am". */
function standing(client: ClientsFound["clients"][number]): string {
  const next = client.next_visit;
  const when = next === null ? copy.noVisit : copy.nextVisit(dayTime(next));
  const visit = client.under_way ? copy.underWay : when;
  return `${clients.stages[client.stage]} · ${visit}`;
}

function Found({ text, found }: { text: string; found: ClientsFound }) {
  if (found.clients.length === 0) {
    return (
      <div role="status">
        <EmptyState look="panel" icon={ACTION_ICONS.search} line={copy.none(text)} />
      </div>
    );
  }
  return (
    <section aria-label={copy.found}>
      <ul className={styles.foundList} data-roomed="">
        {found.clients.map((client) => (
          <li className={typeLook("body", styles.foundRow)} key={client.id}>
            <span className={styles.foundWho}>
              <OpsLink className={textLinkLook({ tight: true })} to={personPath(client.id)}>
                {calledOf(client.name, client.mobile)}
              </OpsLink>
              <span className={typeLook("secondary")}>{standing(client)}</span>
            </span>
            {hasName(client.name) && (
              <span className={styles.foundMobile}>{phoneWords(client.second_number ?? client.mobile)}</span>
            )}
          </li>
        ))}
      </ul>
      {found.more && <p className={typeLook("body", styles.foundMore)}>{copy.more}</p>}
    </section>
  );
}

type Opened = ReturnType<typeof recentClients>[number];

/**
 * A name broken between its words alone, what stands for none ("No name or number") at its plain spaces; a number, where
 * they have given no name, on one line.
 */
function RecentName({ name }: { name: string }) {
  if (!/\p{L}/u.test(name))
    return <span className={typeLook("secondary", classes(strong, styles.recentNumber))}>{name}</span>;
  return (
    <span className={typeLook("body", classes(strong, styles.recentName))}>
      {name.split(/ +/).map((word, index) => (
        <Fragment key={index}>
          {index > 0 && " "}
          <span className={styles.recentWord}>{word}</span>
        </Fragment>
      ))}
    </span>
  );
}

/** Where they stood when opened. */
function Standing({ client: { stage } }: { client: Opened }) {
  return stage === undefined ? null : <Badge tone={STATE_TONES.stage[stage]}>{clients.stages[stage]}</Badge>;
}

/** The clients opened this session, a card each with where they stood, in a row that scrolls sideways on a phone. */
function Recent() {
  const [recent] = useState(() => recentClients().filter((each) => each.inClients === true));
  const mayCall = useMayCall();
  if (recent.length === 0) return null;
  return (
    <section className={styles.recent} aria-labelledby="recent-clients">
      <h2 className={typeLook("body", styles.recentTitle)} id="recent-clients">
        {copy.recent}
      </h2>
      <ul className={styles.recentList}>
        {recent.map((client) => {
          const page = personPath(client.id);
          return (
            <Card as="li" key={client.id} to={mayFollow(mayCall, page) ? page : undefined}>
              <span className={styles.recentClient}>
                <Initials name={markOf(client.name)} small />
                <span className={styles.recentWho}>
                  <RecentName name={client.name} />
                  <Standing client={client} />
                </span>
              </span>
            </Card>
          );
        })}
      </ul>
    </section>
  );
}

/** Clients, or Leads in its place for an old address that asked Clients for the leads. */
export function FindClientScreen() {
  const [leads] = useState(() => leadsAskedFor(location.search));
  useEffect(() => {
    if (leads !== null) redirect(leads);
  }, [leads]);
  return leads === null ? <ClientsPage /> : null;
}

function ClientsPage() {
  // A search another page's header sent here, or the one this entry found before Back came back to it.
  const [kept] = useState(keptSearch);
  const [text, setText] = useState(kept?.text ?? "");
  const [finding, setFinding] = useState<Finding>(() => findingOf(kept));
  const [taken, setTaken] = useState<CallTaken | null>(null);

  // The last search asked, so an answer to an earlier one, arriving late, is dropped.
  const asked = useRef(kept?.text ?? "");
  const find = useCallback(async (typed: string) => {
    asked.current = typed;
    setFinding({ step: "finding" });
    const answer = await api.findClients(typed, { clients_only: true });
    if (asked.current !== typed) return;
    if (!answer.ok) {
      setFinding({ step: "failed", code: answer.code });
      return;
    }
    setFinding({ step: "found", text: typed, found: answer.body });
    keepSearch({ text: typed, found: answer.body });
  }, []);

  useEffect(() => {
    if (kept !== null && kept.found === null) void find(kept.text);
  }, [kept, find]);

  useEffect(() => {
    const typed = text.trim();
    if (typed === asked.current) return;
    if (!askable(typed)) {
      asked.current = typed;
      if (typed === "") setFinding({ step: "idle" });
      return;
    }
    const wait = setTimeout(() => void find(typed), FIND_AFTER_MS);
    return () => {
      clearTimeout(wait);
    };
  }, [text, find]);

  const box = (
    <form
      className={styles.find}
      onSubmit={(event) => {
        event.preventDefault();
        if (askable(text.trim())) void find(text.trim());
        else setFinding({ step: "failed", code: "invalid_request" });
      }}
    >
      <SearchInput label={copy.label} placeholder={copy.label} value={text} onChange={setText} />
    </form>
  );
  return (
    <>
      <PageActions>
        <CallLead onTaken={setTaken} />
      </PageActions>
      {taken !== null && <CallTakenLine taken={taken} className={styles.taken} />}
      {finding.step === "idle" && <Recent />}
      <ClientList
        search={box}
        instead={finding.step === "found" ? <Found text={finding.text} found={finding.found} /> : null}
      />
      {finding.step === "failed" && (
        <Refusal className={styles.error} said={errorText(copy.errors, { code: finding.code })} />
      )}
    </>
  );
}
