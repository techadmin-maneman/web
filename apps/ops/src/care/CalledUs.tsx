// A call they made to us among what was said in their chat (docs/decisions/0470-calls-to-us.md), across it as a note for
// the team is: what it was about, which opens their page on the Timeline, when, how long, and the call in a line or two.

import { TextLink } from "@maneman/ui/TextLink";
import { typeLook } from "@maneman/ui/type";
import { clockOf } from "@maneman/web-kit/dates";
import { timeline } from "../content/timeline.ts";
import { personPath } from "../route.ts";
import type { Conversation, ThreadItem } from "./care-api.ts";
import styles from "./thread.module.css";

type Call = Extract<ThreadItem, { kind: "call_to_us" }>;

export function CalledUs({ call, person }: { readonly call: Call; readonly person: Conversation["person"] }) {
  const what = timeline.callToUs.what(call);
  const note = timeline.callToUs.note(call.text, call.passed);
  const after = [clockOf(call.at), ...(call.seconds > 0 ? [timeline.call.length(call.seconds)] : [])];
  return (
    <li className={typeLook("secondary", styles.note)}>
      <span className={typeLook("secondary", styles.when)}>
        {person === null ? (
          what
        ) : (
          <TextLink tight to={personPath(person.id)}>
            {what}
          </TextLink>
        )}
        {after.map((each) => `\u00a0· ${each.replaceAll(" ", "\u00a0")}`).join("")}
      </span>
      {note !== "" && <span className={styles.text}>{note}</span>}
    </li>
  );
}
