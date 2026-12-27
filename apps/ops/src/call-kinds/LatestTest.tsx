// A kind's latest test call, beside what it says: the last that was scored, marked where the words have changed since.

import { Badge } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { textLinkLook } from "@maneman/ui/TextLink";
import type { Loaded } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { callKinds as copy } from "../content/call-kinds.ts";
import { calls } from "../content/calls.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { staffFirstName } from "../lib/who.ts";
import { triesPath } from "../route.ts";
import type { Kind, Tries } from "./kinds-api.ts";
import type { TryRead } from "./trying.ts";
import { TryResult } from "./TryResult.tsx";
import styles from "./tries.module.css";

/** "Neha’s phone, today, 4:20 pm, 2 min 10 sec", after which words it was rung by where those are others now. */
function underOf({ words, staff, placed_at: at, seconds }: TryRead): string {
  const rung = `${copy.test.phone(staffFirstName(staff))}, ${copy.test.at(at, todayInIndia(apiNow()))}`;
  const older = copy.test.words[words];
  return older === null ? `${rung}, ${calls.length(seconds ?? 0)}` : `${older} ${rung}`;
}

function Latest({ kind, tries, tried }: { readonly kind: Kind; readonly tries: Tries; readonly tried: TryRead }) {
  const rung = tries.callers.filter(({ is }) => is !== "not_rung").length;
  const worse = tries.callers.filter(({ is }) => is === "worse").length;
  return (
    <div className={styles.inset}>
      {tried.words !== "newest" && (
        <p className={styles.mark}>
          <Badge tone="attention">{copy.approve.notTested}</Badge>
        </p>
      )}
      <TryResult
        kind={kind}
        tries={tries}
        tried={tried}
        under={underOf(tried)}
        link={
          rung > 0 && (
            <p className={styles.link}>
              <OpsLink className={textLinkLook()} to={triesPath(kind.id)}>
                {copy.tries.link(rung, tries.callers.length, worse)}
              </OpsLink>
            </p>
          )
        }
      />
    </div>
  );
}

export function LatestTest(props: {
  readonly kind: Kind;
  readonly loaded: Loaded<Tries>;
  readonly onRetry: () => void;
}) {
  const { kind, loaded, onRetry } = props;
  return (
    <Panel titleId="test" title={copy.latestTest}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={onRetry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" &&
        (loaded.value.latest === null ? (
          <EmptyState look="line" line={copy.notRung} />
        ) : (
          <Latest kind={kind} tries={loaded.value} tried={loaded.value.latest} />
        ))}
    </Panel>
  );
}
