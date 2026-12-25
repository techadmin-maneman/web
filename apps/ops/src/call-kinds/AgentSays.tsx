// What a person should know or do about a kind's agent, over the page's words; nothing where all is well or on its way.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Notice, type NoticeTone } from "@maneman/ui/Notice";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { focusHead } from "../lib/focus-head.ts";
import { isTheirs, partsOutside, wordsOutside, type Agent } from "./agent-state.ts";
import { ChangedOutside } from "./ChangedOutside.tsx";
import type { KindActs } from "./KindActions.tsx";
import { FileLinks } from "./KindFiles.tsx";
import type { Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";

/** Its words, and what may be done beside them. */
function Says({ tone, words, children }: { tone: NoticeTone; words: ReactNode; children?: ReactNode }) {
  return (
    <Notice tone={tone}>
      <div className={styles.says}>
        <span>{words}</span>
        {children}
      </div>
    </Notice>
  );
}

interface Props {
  readonly kind: Kind;
  readonly acts: KindActs;
  readonly onKind: (kind: Kind) => void;
}

/** Why it is not in step, where it was tried and failed. */
function Fault({ agent, acts, kind: { mine, draft } }: { agent: Agent } & Pick<Props, "acts" | "kind">) {
  const { fault, state, waits } = agent;
  if (fault === null || state === "up_to_date") return null;
  const today = todayInIndia(apiNow());
  const goBy = waits ? copy.agent.waits : copy.agent.before;
  // Where somebody's own words may be on calls, ours of before are not said to be.
  const meanwhile = !waits && isTheirs(agent) ? "" : ` ${goBy}.`;
  switch (fault.why) {
    case "unreachable":
      return <Says tone="warning" words={copy.agent.late(fault.since, today)} />;
    case "refused": {
      const refused = fault.again ? copy.agent.refusedAgain : copy.agent.refused;
      return (
        <Says tone="bad" words={`${refused(fault.since, today, draft !== null)}${meanwhile}`}>
          {mine && (
            <Button
              variant="secondary"
              size="small"
              icon={VERBS.retry}
              busy={acts.trying}
              settling={acts.busy && !acts.trying}
              onClick={() => void acts.tryAgain()}
            >
              {copy.agent.tryAgain}
            </Button>
          )}
        </Says>
      );
    }
    case "too_long":
      if (fault.too_long === null) return null;
      return (
        <Says
          tone="bad"
          words={
            <>
              {copy.approve.tooLong(fault.too_long.pages)}
              <FileLinks files={[fault.too_long.longest]} />.{meanwhile}
            </>
          }
        />
      );
  }
}

export function AgentSays({ kind, acts, onKind }: Props) {
  /** The kind as it was when what changed was opened, to be read on whatever comes of it since. */
  const [seen, setSeen] = useState<Kind | null>(null);
  const { agent } = kind;
  const changed = agent?.changed_outside ?? null;
  const close = () => {
    setSeen(null);
    focusHead();
  };
  return (
    <>
      {/* Always here, so that what comes by itself, such as a refusal, is told as it comes. */}
      <div role="status" className={styles.told}>
        {agent !== null && <Fault agent={agent} acts={acts} kind={kind} />}
        {changed !== null && (
          <Says
            tone="warning"
            words={
              // Ours is sent again only once the refusal, or the length, is put right.
              agent?.state === "not_updated" && changed.put_back === null
                ? `${copy.agent.outside.title}.`
                : copy.agent.outside.says(changed.put_back, todayInIndia(apiNow()))
            }
          >
            {partsOutside(wordsOutside(changed)).length > 0 && (
              <Button
                variant="secondary"
                size="small"
                words
                onClick={() => {
                  acts.setCame(null);
                  setSeen(kind);
                }}
              >
                {copy.agent.outside.see}
              </Button>
            )}
          </Says>
        )}
      </div>
      {seen !== null && (
        <ChangedOutside
          kind={seen}
          onKind={onKind}
          onClose={close}
          onGone={(words) => {
            close();
            acts.setCame({ tone: "warning", words });
          }}
        />
      )}
    </>
  );
}
