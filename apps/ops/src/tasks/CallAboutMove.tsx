// A move the client has not heard of, settled from its row: the number to call, and "Told by phone" once ops have
// called. The task leaves the board once the call is recorded, as it does from the dispatch board's drawer.

import { VERBS } from "@maneman/brand/action-icons";
import { IconButton } from "@maneman/ui/IconButton";
import { RefusedPress } from "@maneman/ui/Refusal";
import { TextLink } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useState } from "react";
import { api, type Task, type TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { phoneWords } from "../lib/phone.ts";
import styles from "./tasks.module.css";

const copy = tasks.call;

export function CallAboutMove({
  group,
  task,
  subject,
  onTold,
}: {
  group: TaskGroup["group"];
  task: Task;
  /** Who the task heads with, which each action names to a screen reader. */
  subject: string;
  /** The call is recorded, or was already: the task is done. */
  onTold: () => void;
}) {
  const mayTell = useAccess().mayCall("POST /api/dispatch/moves/{id}/told");
  const [busy, once] = useOneAtATime();
  const [failed, setFailed] = useState(false);
  const mobile = task.person?.mobile;
  if (group !== "untold_move" || mobile === undefined) return null;
  const isWrong = task.facts.group === "untold_move" && task.facts.number_wrong === true;

  const record = () =>
    once(async () => {
      setFailed(false);
      const answer = await api.toldByPhone(task.id);
      // Not found: someone recorded the call meanwhile, or a later move told the client. Either way it is done.
      if (!answer.ok && answer.code !== "not_found") {
        setFailed(true);
        return;
      }
      onTold();
      say({ words: SAID.saved });
    });

  return (
    <span className={styles.acts}>
      {!isWrong && (
        <TextLink href={`tel:${mobile}`}>
          {copy.call(phoneWords(mobile))}
          <VisuallyHidden>{` · ${subject}`}</VisuallyHidden>
        </TextLink>
      )}
      {mayTell && (
        <IconButton
          size="small"
          d={VERBS.logCall}
          label={`${busy ? copy.recording : copy.told} · ${subject}`}
          busy={busy}
          onClick={() => void record()}
        />
      )}
      {failed && <RefusedPress row={subject} said={copy.failed} again={() => void record()} />}
    </span>
  );
}
