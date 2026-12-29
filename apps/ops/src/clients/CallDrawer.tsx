// A call the assistant made to them, read only, in the drawer its line on the Timeline opens (./Timeline.tsx): what it
// came to, what it found out, and, for those who may read their chats, what was said.

import { Badge } from "@maneman/ui/Badge";
import { Drawer } from "@maneman/ui/Drawer";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { Fact } from "@maneman/ui/DescriptionList";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { failedRequestId, useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { useCallback } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { timeline } from "../content/timeline.ts";
import { useAccess } from "../lib/access.ts";
import { foundWords } from "../lib/found-answer.ts";
import styles from "./call-drawer.module.css";
import { clientsApi } from "./clients-api.ts";
import { momentOf, noteOf, shortOf, type About, type Of } from "./timeline-words.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = timeline.call;
/** What the assistant is called in the voice it spoke in, as the call's own page has it (../calls/CallScreen.tsx). */
const nameOf = (voice: keyof typeof callKinds.voices | null): string =>
  voice === null ? copy.assistant : callKinds.voices[voice];

type Call = Of<"call">;

/** What was said on a call, for those who may read their chats. */
export function Transcript({ call, about }: { readonly call: Pick<Call, "id">; readonly about: About }) {
  const { clientId } = about;
  const load = useCallback(() => clientsApi.callTranscript(clientId, call.id), [clientId, call.id]);
  const [loaded, retry] = useLoad(load);
  // One the provider kept no words of has no section.
  if (loaded.state === "loaded" && loaded.value.turns.length === 0) return null;
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.transcript}</h3>
      {whenLoaded(loaded, {
        loading: <PanelLoading />,
        failed: <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />,
        loaded: ({ turns, voice }) => (
          <dl className={styles.transcript}>
            {turns.map(({ who, said }, nth) => (
              <div key={String(nth)}>
                <dt>{who === "person" ? shortOf(about.name) : nameOf(voice)}</dt>
                <dd>{said}</dd>
              </div>
            ))}
          </dl>
        ),
      })}
    </section>
  );
}

/** What a call found out; nothing where no answer is known. */
export function FoundOut({ found }: Pick<Call, "found">) {
  if (found.every(({ answer }) => answer === null)) return null;
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.found}</h3>
      <div className={form.record}>
        {found.map((each) => (
          <Fact key={each.name} term={each.name} details={foundWords(each)} />
        ))}
      </div>
    </section>
  );
}

export function CallDrawer(props: { readonly call: Call; readonly about: About; readonly onClose: () => void }) {
  const { call, about } = props;
  const { result, seconds } = call;
  const mayRead = useAccess().mayCall("GET /api/clients/{id}/calls/{call_id}/transcript");
  const note = noteOf(call);
  return (
    <Drawer title={copy.title} sub={about.name} onClose={props.onClose}>
      <div className={form.record}>
        <Fact
          term={copy.rows.result}
          details={
            <Badge tone={result === "done" ? STATE_TONES.call.done : STATE_TONES.call.other}>
              {copy.cameTo(result, seconds)}
            </Badge>
          }
        />
        <Fact term={copy.rows.flow} details={copy.step(call.flow, call.nth)} />
        <Fact term={copy.rows.when} details={momentOf(call.at)} />
        {seconds > 0 && <Fact term={copy.rows.length} details={copy.length(seconds)} />}
        <Fact term={copy.rows.tries} details={copy.tries(call.tries, call.tries_most)} />
        {note !== null && note !== "" && <Fact term={copy.rows.note} details={note} />}
      </div>
      <FoundOut found={call.found} />
      {mayRead && seconds > 0 && <Transcript call={call} about={about} />}
    </Drawer>
  );
}
