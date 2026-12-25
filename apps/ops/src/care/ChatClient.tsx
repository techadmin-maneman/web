// Who a chat is with, at the inbox's right (docs/decisions/0140-the-client-panel.md). The chat's head names them, so
// the column starts at their facts: a client's next and last visit, free service visits, city and Care person, then
// what Care do for them, the photographs they sent with their reports, and last their use of the site and the app.
// One of our technicians: their city and their page. A number nobody is known by: said so.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { buttonLook } from "@maneman/ui/Button";
import { useLoad } from "@maneman/ui/useLoad";
import { Note } from "@maneman/ui/Note";
import { Toast } from "@maneman/ui/Toast";
import { focusIfLost } from "@maneman/ui/arrival";
import { useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { type ChatThread, type Conversation } from "./care-api.ts";
import { care as copy } from "../content/care.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { staffName } from "../lib/who.ts";
import { technicianPath } from "../route.ts";
import { CareMove, careWords, type Named } from "./CarePerson.tsx";
import { CityMatter } from "./CityMatter.tsx";
import { ClientLinks, ClientPanel, ClientUse } from "./ClientPanel.tsx";
import { LinkAccount } from "./LinkAccount.tsx";
import { RemedyForm } from "./Remedies.tsx";
import { ReportPhotos } from "./ReportPhotos.tsx";
import { UnlinkAccount } from "./UnlinkAccount.tsx";
import { typeLook } from "@maneman/ui/type";
import care from "./care.module.css";
import styles from "./thread.module.css";

const thread = copy.thread;

/** One of our technicians: their city, as the roster has it, and their page. */
function TechnicianSide({ id }: { id: string }) {
  const [roster] = useLoad(api.roster);
  const city = roster.state === "loaded" ? roster.value.technicians.find((each) => each.id === id)?.city : undefined;
  return (
    <>
      {city !== undefined && (
        <dl className={typeLook("secondary", care.facts)}>
          <dt>{copy.panel.city}</dt>
          <dd>{city ?? copy.panel.noAddress}</dd>
        </dl>
      )}
      <div className={care.panelLinks}>
        <OpsLink
          className={buttonLook({ variant: "secondary", size: "small", iconOnly: true })}
          icon={ACTION_ICONS.arrowUpRight}
          to={technicianPath(id)}
        >
          {thread.technicianPage}
        </OpsLink>
      </div>
    </>
  );
}

/**
 * A client: their facts with their Care person among them, what Care do for them, moving them on, then their use. One
 * marked not a client has no Care person to move them to.
 */
function ClientSide(props: {
  readonly conversation: Conversation;
  readonly mayAct: boolean;
  /** The chat as it stands once its Instagram account is taken off them, and what to say of it. */
  readonly onUnlinked: (thread: ChatThread, said: string) => void;
}) {
  const { conversation, mayAct } = props;
  const personId = conversation.person?.id ?? "";
  const { care_person: email, care_name: name } = conversation;
  /** Whom Care moved them to here, until the chat is read again and says so itself. */
  const [moved, setMoved] = useState<{ readonly from: string | null; readonly to: Named } | null>(null);
  const read = email === null ? null : { email, name };
  const carePerson = moved !== null && moved.from === email ? moved.to : read;
  const marked = conversation.not_a_client === true;
  const theirs = marked ? copy.panel.none : careWords(carePerson, conversation.care_person, conversation.covered_by);
  // A lead's is their owner in Growth, moved on their own page.
  const answers =
    conversation.lead && email !== null
      ? ([copy.panel.owner, staffName(email)] as const)
      : ([copy.carePerson.label, theirs] as const);
  return (
    <>
      <ClientPanel personId={personId} answers={answers} />
      <div className={care.panelLinks}>
        <ClientLinks personId={personId} />
        {mayAct && <RemedyForm personId={personId} />}
        {mayAct && <CityMatter conversationId={conversation.id} />}
        {conversation.instagram !== null && (
          <UnlinkAccount
            conversationId={conversation.id}
            personId={personId}
            name={conversation.person?.name ?? ""}
            onThread={props.onUnlinked}
          />
        )}
      </div>
      <ReportPhotos conversationId={conversation.id} />
      {!marked && !conversation.lead && (
        <CareMove
          personId={personId}
          now={carePerson}
          onMoved={(to) => {
            setMoved({ from: email, to });
          }}
        />
      )}
      {/* Last: it waits on PostHog, so nothing above it moves when it lands. */}
      <ClientUse personId={personId} />
    </>
  );
}

export function ChatClient(props: {
  readonly conversation: Conversation;
  /** The chat as linking its Instagram account, or taking it off them, left it, for the list and the chat beside this. */
  readonly onChanged: (conversation: Conversation) => void;
}) {
  const { conversation } = props;
  const { person, technician, instagram } = conversation;
  const mayAct = useAccess().mayCall("POST /api/conversations/{id}/replies");
  const [said, say] = useSaid();
  const side = useRef<HTMLElement>(null);
  const linked = (thread: ChatThread, words: string) => {
    say(words);
    props.onChanged(thread.conversation);
  };
  const nobodys = technician === null && person === null;
  // What was pressed goes as the chat becomes somebody's, or nobody's again.
  const was = useRef(nobodys);
  useEffect(() => {
    if (was.current !== nobodys) focusIfLost(side.current, { preventScroll: true });
    was.current = nobodys;
  }, [nobodys]);
  return (
    <aside ref={side} className={styles.client} aria-label={copy.panel.title}>
      {technician !== null && <TechnicianSide id={technician.id} />}
      {technician === null && person !== null && (
        // The chat somebody else's meanwhile, a form open about the first is put away, not sent about the second.
        <ClientSide key={person.id} conversation={conversation} mayAct={mayAct} onUnlinked={linked} />
      )}
      {nobodys && instagram !== null && <LinkAccount conversationId={conversation.id} onThread={linked} />}
      {nobodys && instagram === null && <Note>{copy.panel.noRecord}</Note>}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </aside>
  );
}
