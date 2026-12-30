// The way into a client's page: any part of a name, or four or more digits of a number, found as it is typed and sent
// in the body so a number stays out of URLs and logs (src/routes/ops/clients.ts). The search and its results are kept in the history entry, so
// Back finds them; before a search, the clients opened this session (lib/client-search.ts), then every client
// (./ClientList.tsx). A lead is in none of the three: they are on Leads (../leads/LeadsScreen.tsx) until they are fitted.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { SearchInput } from "@maneman/ui/SearchInput";
import { Badge } from "@maneman/ui/Badge";
import { Initials } from "@maneman/ui/Initials";
import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { hasName } from "@rules/lib/person-name.ts";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type ClientsFound } from "../api.ts";
import { clients } from "../content.ts";
import { dropSearch, keepSearch, keptSearch, recentClients, type KeptSearch } from "../lib/client-search.ts";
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
import { dayTime } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = clients.find;

/** A pause in typing long enough to search: the API is asked once a word is down, not at every key. */
const FIND_AFTER_MS = 300;

/** As much as the API takes of a search. */
const TYPED_MOST = 60;

/** What the API takes: two letters of a name, or four digits of a number. */
const askable = (typed: string): boolean =>
  (typed.match(/\p{L}/gu) ?? []).length >= 2 || (typed.match(/\d/g) ?? []).length >= 4;

/** Where the search stands, with the words it was for. */
type Finding =
  | { readonly step: "idle" }
  /** `inPlace`, what the last search came to stands in the list's place, and so does the wait for the next. */
  | { readonly step: "finding"; readonly inPlace: boolean }
  | { readonly step: "found"; readonly text: string; readonly found: ClientsFound }
  | { readonly step: "failed"; readonly text: string; readonly failure: Failure; readonly requestId: string | null }
  /** Asked for with too little typed to find anyone by. */
  | { readonly step: "short" };

const IDLE: Finding = { step: "idle" };

/** Asked again: its wait stands where the last search's answer did, or behind the list where none had come. */
const askedAfter = (was: Finding): Finding => ({
  step: "finding",
  inPlace: was.step === "finding" ? was.inPlace : was.step !== "idle",
});

function findingOf(kept: KeptSearch | null): Finding {
  const found = kept?.found ?? null;
  return kept === null || found === null ? IDLE : { step: "found", text: kept.text, found };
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
    <>
      <ListRows label={copy.found} inPanel>
        {found.clients.map((client) => (
          <ListRow
            key={client.id}
            title={calledOf(client.name, client.mobile)}
            meta={standing(client)}
            end={hasName(client.name) ? phoneWords(client.second_number ?? client.mobile) : undefined}
            to={personPath(client.id)}
          />
        ))}
      </ListRows>
      {found.more && <Note>{copy.more}</Note>}
    </>
  );
}

/** What stands in the list's place: what a search found or why it did not, or that it is asked again; null for the list. */
function insteadOf(finding: Finding, again: (text: string) => void): ReactNode {
  switch (finding.step) {
    case "idle":
      return null;
    case "finding":
      return finding.inPlace ? <PanelLoading /> : null;
    case "found":
      return <Found text={finding.text} found={finding.found} />;
    case "short":
      return <PanelMissing line={copy.errors.invalid_request} />;
    case "failed": {
      const { text, failure, requestId } = finding;
      const said = errorText(copy.errors, failure);
      // Asked again, one not theirs to make is refused again.
      if (failure.code === "not_permitted") return <PanelMissing line={said} />;
      return (
        <PanelFailed
          message={said}
          requestId={requestId}
          onRetry={() => {
            again(text);
          }}
        />
      );
    }
  }
}

/** What a search came to, read out: how many, and that there are more; nothing for none, which its own line says. */
function cameTo(finding: Finding): string {
  if (finding.step !== "found" || finding.found.clients.length === 0) return "";
  const many = clients.list.sub(finding.found.clients.length, null);
  return finding.found.more ? `${many}. ${copy.more}` : many;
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

/** The search on the page: what is typed, where it stands, and the ways to ask. */
function useFinding() {
  // A search another page's header sent here, or the one this entry found before Back came back to it.
  const [kept] = useState(keptSearch);
  const [text, setText] = useState(kept?.text ?? "");
  const [finding, setFinding] = useState<Finding>(() => findingOf(kept));

  /** The words last asked, "" once there are none; and the number of that asking, so only its own answer is heard. */
  const asked = useRef({ words: kept?.text ?? "", nth: 0 });
  const find = useCallback(async (words: string) => {
    const nth = asked.current.nth + 1;
    asked.current = { words, nth };
    setFinding(askedAfter);
    const answer = await api.findClients(words, { clients_only: true });
    if (asked.current.nth !== nth) return;
    if (!answer.ok) {
      setFinding({ step: "failed", text: words, failure: answer, requestId: answer.requestId });
      return;
    }
    setFinding({ step: "found", text: words, found: answer.body });
    keepSearch({ text: words, found: answer.body });
  }, []);

  // An answer that comes once the page is left is nobody's, and would be kept in the next page's entry.
  useEffect(
    () => () => {
      asked.current = { words: "", nth: asked.current.nth + 1 };
    },
    [],
  );

  useEffect(() => {
    if (kept !== null && kept.found === null) void find(kept.text);
  }, [kept, find]);

  useEffect(() => {
    const typed = text.trim();
    if (!askable(typed)) {
      // An answer still on its way is for words no longer there.
      asked.current = { words: "", nth: asked.current.nth + 1 };
      if (typed === "") dropSearch();
      setFinding((was) => (typed !== "" && was.step === "found" ? was : IDLE));
      return;
    }
    if (typed === asked.current.words) return;
    const wait = setTimeout(() => {
      if (asked.current.words !== typed) void find(typed);
    }, FIND_AFTER_MS);
    return () => {
      clearTimeout(wait);
    };
  }, [text, find]);

  const submit = () => {
    const typed = text.trim();
    if (askable(typed)) void find(typed);
    else if (typed !== "") setFinding({ step: "short" });
  };
  return { text, setText, finding, find, submit };
}

function ClientsPage() {
  const { text, setText, finding, find, submit } = useFinding();
  const [taken, setTaken] = useState<CallTaken | null>(null);
  const box = (
    <form
      className={styles.find}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <SearchInput label={copy.label} placeholder={copy.label} value={text} maxLength={TYPED_MOST} onChange={setText} />
    </form>
  );
  return (
    <>
      <PageActions>
        <CallLead onTaken={setTaken} />
      </PageActions>
      {taken !== null && <CallTakenLine taken={taken} className={styles.taken} />}
      <VisuallyHidden>
        <span role="status">{cameTo(finding)}</span>
      </VisuallyHidden>
      {finding.step === "idle" && text.trim() === "" && <Recent />}
      <ClientList search={box} instead={insteadOf(finding, (words) => void find(words))} />
    </>
  );
}
