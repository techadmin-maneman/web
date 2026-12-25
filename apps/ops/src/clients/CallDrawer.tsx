// A call the assistant made to them, read only, in the drawer its line on the Timeline opens (./Timeline.tsx): what it
// came to, what it found out, and, for those who may read their chats, what was said.

import { Badge } from "@maneman/ui/Badge";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { ReadRow } from "@maneman/ui/RecordRows";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { failedRequestId, useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { quantity } from "@maneman/web-kit/figures";
import { timeOfDay, UNBROKEN } from "@rules/lib/time-range.ts";
import { useCallback } from "react";
import { timeline } from "../content/timeline.ts";
import { useAccess } from "../lib/access.ts";
import styles from "./call-drawer.module.css";
import { clientsApi } from "./clients-api.ts";
import { dayOf, momentOf, noteOf, shortOf, type About, type Of } from "./timeline-words.ts";

const copy = timeline.call;

type Call = Of<"call">;

function answerWords({ type, answer }: Call["found"][number], today: string): string {
  if (answer === null) return copy.answers.notKnown;
  if (typeof answer === "boolean") return answer ? copy.answers.yes : copy.answers.no;
  if (typeof answer === "number") return quantity(answer);
  if (type === "time") return timeOfDay(answer, UNBROKEN);
  return type === "day" ? dayOf(answer, today) : answer;
}

function Transcript({ call, about }: { readonly call: Call; readonly about: About }) {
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
        loaded: ({ turns }) => (
          <dl className={styles.transcript}>
            {turns.map(({ who, said }, nth) => (
              <div key={String(nth)}>
                <dt>{who === "assistant" ? copy.assistant : shortOf(about.name)}</dt>
                <dd>{said}</dd>
              </div>
            ))}
          </dl>
        ),
      })}
    </section>
  );
}

export function CallDrawer(props: { readonly call: Call; readonly about: About; readonly onClose: () => void }) {
  const { call, about } = props;
  const { result, seconds, found } = call;
  const mayRead = useAccess().mayCall("GET /api/clients/{id}/calls/{call_id}/transcript");
  const note = noteOf(call);
  return (
    <FormDrawer title={copy.title} sub={about.name} onClose={props.onClose}>
      <div className={form.record}>
        <ReadRow
          label={copy.rows.result}
          value={<Badge tone={result === "done" ? "done" : "neutral"}>{copy.cameTo(result, seconds)}</Badge>}
        />
        <ReadRow label={copy.rows.flow} value={copy.step(call.flow, call.nth)} />
        <ReadRow label={copy.rows.when} value={momentOf(call.at, about.today)} />
        {seconds > 0 && <ReadRow label={copy.rows.length} value={copy.length(seconds)} />}
        <ReadRow label={copy.rows.tries} value={copy.tries(call.tries, call.tries_most)} />
        {note !== null && note !== "" && <ReadRow label={copy.rows.note} value={note} />}
      </div>
      {found.some(({ answer }) => answer !== null) && (
        <section className={form.group}>
          <h3 className={typeLook("card", form.ruleTitle)}>{copy.found}</h3>
          <div className={form.record}>
            {found.map((each) => (
              <ReadRow key={each.name} label={each.name} value={answerWords(each, about.today)} />
            ))}
          </div>
        </section>
      )}
      {mayRead && seconds > 0 && <Transcript call={call} about={about} />}
    </FormDrawer>
  );
}
