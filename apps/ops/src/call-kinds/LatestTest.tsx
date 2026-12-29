// A kind's latest test call, beside what it says: the last that was scored, marked where nobody has tested the words as they are.

import { Badge } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { textLinkLook } from "@maneman/ui/TextLink";
import type { Loaded } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { countsOf } from "@rules/policy/call-tries.ts";
import { callKinds as copy } from "../content/call-kinds.ts";
import { calls } from "../content/calls.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import scored from "../lib/scored.module.css";
import { staffFirstName } from "../lib/who.ts";
import { triesPath } from "../route.ts";
import type { Tries } from "./kinds-api.ts";
import type { TryRead } from "./trying.ts";
import { TryResult } from "./TryResult.tsx";
import styles from "./tries.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

/** "Neha’s phone, today, 4:20 pm, 2 min 10 sec", after which words it was rung by where those are others now. */
function underOf({ words, staff, placed_at: at, seconds }: TryRead): string {
  const rung = `${copy.test.phone(staffFirstName(staff))}, ${copy.test.at(at, todayInIndia(apiNow()))}`;
  const older = copy.test.words[words];
  return older === null ? `${rung}, ${calls.length(seconds ?? 0)}` : `${older} ${rung}`;
}

/** Whether any caller has a score on the words as they are: the draft's where it says something new, else those on calls. */
const isTested = ({ callers, alone }: Tries): boolean =>
  callers.some(({ now, next }) => (alone === "nothing_new" ? now : next) !== null);

function Latest({ id, tries, tried }: { readonly id: string; readonly tries: Tries; readonly tried: TryRead }) {
  const { worse, not_rung: left } = countsOf(tries.callers);
  const all = tries.callers.length;
  return (
    <div className={scored.inset}>
      {!isTested(tries) && (
        <p className={styles.mark}>
          <Badge tone={STATE_TONES.kind.not_tested}>{copy.approve.notTested}</Badge>
        </p>
      )}
      <TryResult
        {...{ tries, tried }}
        under={underOf(tried)}
        link={
          isTested(tries) && (
            <p className={styles.link}>
              <OpsLink className={textLinkLook()} to={triesPath(id)}>
                {copy.tries.link(all - left, all, worse)}
              </OpsLink>
            </p>
          )
        }
      />
    </div>
  );
}

export function LatestTest(props: {
  readonly id: string;
  readonly loaded: Loaded<Tries>;
  readonly onRetry: () => void;
}) {
  const { id, loaded, onRetry } = props;
  return (
    <Panel titleId="test" title={copy.latestTest}>
      {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={onRetry} />}
      {loaded.state === "loaded" &&
        (loaded.value.latest === null ? (
          <EmptyState look="line" line={copy.notRung} />
        ) : (
          <Latest id={id} tries={loaded.value} tried={loaded.value.latest} />
        ))}
    </Panel>
  );
}
