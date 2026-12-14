// The way into a client's page: any part of a name, or four or more digits of a number, found as it is typed and sent
// in the body so a number stays out of URLs and logs (src/routes/ops/clients.ts). The search and its results are kept in the history entry, so
// Back finds them; before a search, the clients opened this session (lib/client-search.ts), then every client
// (./ClientList.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { SearchInput } from "@maneman/ui/SearchInput";
import { Badge } from "@maneman/ui/Badge";
import { Initials } from "@maneman/ui/Initials";
import { tileLook } from "@maneman/ui/Tile";
import { errorText } from "@maneman/web-kit/refusal";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { hasName } from "@rules/lib/person-name.ts";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, type ClientsFound } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clients } from "../content.ts";
import { keepSearch, keptSearch, recentClients, type KeptSearch } from "../lib/client-search.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { phoneWords } from "../lib/phone.ts";
import { clientPath } from "../route.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { CallLead, CallTakenLine, type CallTaken } from "./CallLead.tsx";
import { ClientList } from "./ClientList.tsx";
import styles from "./clients.module.css";
import { STAGE_TONES } from "../lib/client-states.ts";
import { Refusal } from "@maneman/ui/Refusal";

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

/** "Fitted · Next visit Sat 20 Sep, 10:30 am"; "Not a client" alone for one marked so. */
function standing(client: ClientsFound["clients"][number]): string {
  if (client.not_a_client) return clients.notAClient;
  const next = client.next_visit;
  const when = next === null ? copy.noVisit : copy.nextVisit(`${shortDate(indiaDate(next))}, ${indiaClock(next)}`);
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
          <li className={styles.foundRow} key={client.id}>
            <span className={styles.foundWho}>
              <OpsLink className={styles.foundName} to={clientPath(client.id, "visits")}>
                {calledOf(client.name, client.mobile)}
              </OpsLink>
              <span className={styles.foundStanding}>{standing(client)}</span>
            </span>
            {hasName(client.name) && (
              <span className={styles.foundMobile}>{phoneWords(client.second_number ?? client.mobile)}</span>
            )}
          </li>
        ))}
      </ul>
      {found.more && <p className={styles.foundMore}>{copy.more}</p>}
    </section>
  );
}

type Opened = ReturnType<typeof recentClients>[number];

/**
 * A name broken between its words alone, what stands for none ("No name or number") at its plain spaces; a number, where
 * they have given no name, on one line.
 */
function RecentName({ name }: { name: string }) {
  if (!/\p{L}/u.test(name)) return <span className={styles.recentNumber}>{name}</span>;
  return (
    <span className={styles.recentName}>
      {name.split(/ +/).map((word, index) => (
        <Fragment key={index}>
          {index > 0 && " "}
          <span className={styles.recentWord}>{word}</span>
        </Fragment>
      ))}
    </span>
  );
}

/** Where they stood when opened, or that they are no client to be. */
function Standing({ client: { stage, notAClient } }: { client: Opened }) {
  if (notAClient === true) return <Badge>{clients.notAClient}</Badge>;
  return stage === undefined ? null : <Badge tone={STAGE_TONES[stage]}>{clients.stages[stage]}</Badge>;
}

/** The clients opened this session, a card each with where they stood, in a row that scrolls sideways on a phone. */
function Recent() {
  const [recent] = useState(recentClients);
  if (recent.length === 0) return null;
  return (
    <section className={styles.recent} aria-labelledby="recent-clients">
      <h2 className={styles.recentTitle} id="recent-clients">
        {copy.recent}
      </h2>
      <ul className={styles.recentList}>
        {recent.map((client) => (
          <li key={client.id}>
            <OpsLink className={tileLook(styles.recentCard)} to={clientPath(client.id, "visits")}>
              <Initials name={markOf(client.name)} small />
              <span className={styles.recentWho}>
                <RecentName name={client.name} />
                <Standing client={client} />
              </span>
            </OpsLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FindClientScreen() {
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
    const answer = await api.findClients(typed);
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
