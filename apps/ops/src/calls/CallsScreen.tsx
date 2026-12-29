// Calls · To review: the AI calls of the caller's own team, those waiting first, the worst at the top
// (docs/decisions/0465-calls-reviewed.md). Each opens on a page of its own.

import { Badge } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Segmented } from "@maneman/ui/Segmented";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { Toolbar } from "@maneman/ui/Toolbar";
import { typeLook } from "@maneman/ui/type";
import { failedRequestId, useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useCallback, type ReactNode } from "react";
import { calls as copy } from "../content/calls.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { useCity } from "../lib/city.ts";
import { useIsPhone } from "../lib/media.ts";
import { useViewAsked } from "../lib/view-asked.ts";
import { staffFirstName } from "../lib/who.ts";
import { callPath } from "./call-path.ts";
import { callsApi, nameOf, waitingKey, type CallListed, type CallTab } from "./calls-api.ts";
import { useWasLast } from "./last-one.ts";
import styles from "./calls-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const TABS = ["waiting", "reviewed"] as const satisfies readonly CallTab[];

const isBad = ({ standing }: CallListed): boolean => standing === "rule_broken" || standing === "low";

/** Why it is where it is in the list: the rules it broke, why it has no score, or the line it lost most on. */
function whyOf({ rules, unscored, line }: CallListed): string {
  if (rules.length > 0) return rules.join(", ");
  if (unscored !== null) return copy.unscored[unscored];
  return line === null ? "" : copy.lostOn(line);
}

function Why({ call }: { readonly call: CallListed }) {
  if (call.rules.length === 0) return whyOf(call);
  return (
    <span className={styles.rules}>
      {call.rules.map((rule) => (
        <Badge key={rule} tone={STATE_TONES.call.rule_broken}>
          {rule}
        </Badge>
      ))}
    </span>
  );
}

/** Its score, red where it is low, with what it was first. */
function Score({ call }: { readonly call: CallListed }): ReactNode {
  const { score, first_score: first } = call;
  const small = typeLook("secondary", styles.quiet);
  if (score === null) return <span className={small}>{copy.notScored}</span>;
  return (
    <>
      {isBad(call) ? <strong className={styles.low}>{score}</strong> : score}
      {first !== null && first !== score && <span className={small}>, {copy.was(first)}</span>}
    </>
  );
}

function CallTable({ calls, tab, today }: { calls: readonly CallListed[]; tab: CallTab; today: string }) {
  const { columns } = copy;
  return (
    <Table className={styles.long}>
      <thead>
        <tr>
          <th scope="col">{columns.person}</th>
          <th scope="col">{columns.why}</th>
          <th scope="col">{columns.score}</th>
          <th scope="col">{columns.kind}</th>
          <th scope="col">{columns.when}</th>
          <th scope="col">{tab === "waiting" ? columns.length : columns.by}</th>
        </tr>
      </thead>
      <tbody>
        {calls.map((call) => (
          <tr key={call.id}>
            <RowHead>
              <OpsLink className={textLinkLook({ compact: true })} to={callPath(call.id)}>
                {nameOf(call)}
              </OpsLink>
            </RowHead>
            <td>
              <Why call={call} />
            </td>
            <td className={styles.whole}>
              <Score call={call} />
            </td>
            <td>{call.kind}</td>
            <td>{copy.when(call.at, today)}</td>
            <td>{call.reviewed === null ? copy.length(call.seconds) : staffFirstName(call.reviewed.by)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function CallRows({ calls, today }: { calls: readonly CallListed[]; today: string }) {
  return (
    <ViewRows
      rows={calls}
      label={copy.label}
      row={(call) => ({
        key: call.id,
        title: nameOf(call),
        meta: dotted(whyOf(call) || null, call.kind, copy.when(call.at, today)),
        end: <Score call={call} />,
        endFigure: call.score !== null,
        to: callPath(call.id),
        wrap: true,
      })}
    />
  );
}

function List({ calls, tab }: { readonly calls: readonly CallListed[]; readonly tab: CallTab }) {
  const phone = useIsPhone();
  const today = todayInIndia(apiNow());
  if (calls.length === 0) return <EmptyState look="panel" line={copy.none[tab]} done={tab === "waiting"} />;
  return (
    <Panel titleId="calls" title={copy.label} titleHidden>
      {phone ? (
        <CallRows calls={calls} today={today} />
      ) : (
        <TableScroll labelledBy="calls">
          <CallTable calls={calls} tab={tab} today={today} />
        </TableScroll>
      )}
    </Panel>
  );
}

/** Where a list stops, and the way to the rest where the person has one: a review, or a city not yet chosen. */
function Stops({ tab, shown, waiting }: { readonly tab: CallTab; readonly shown: number; readonly waiting: number }) {
  const { city, cities } = useCity();
  const { mayCall } = useAccess();
  const { more } = copy;
  return (
    <p className={typeLook("body", styles.more)}>
      {tab === "waiting"
        ? more.waiting(shown, waiting, mayCall("POST /api/calls/{id}/review"))
        : more.reviewed(shown, city === null && cities.length > 1)}
    </p>
  );
}

export function CallsScreen() {
  const { city } = useCity();
  const [tab, setTab] = useViewAsked(TABS, "waiting");
  const [loaded, retry] = useLoad(
    useCallback(() => callsApi.calls(tab, city), [tab, city]),
    waitingKey(tab, city),
  );
  const wasLast = useWasLast();
  const waiting = valueOfLoad(loaded)?.waiting ?? 0;
  return (
    <>
      <Toolbar label={copy.label}>
        <Segmented
          label={copy.show}
          value={tab}
          onChange={setTab}
          options={[
            ["waiting", copy.tabs.waiting, waiting],
            ["reviewed", copy.tabs.reviewed],
          ]}
        />
      </Toolbar>
      {wasLast && <Toast>{copy.page.last}</Toast>}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />}
      {loaded.state === "loaded" && <List calls={loaded.value.calls} tab={tab} />}
      {loaded.state === "loaded" && loaded.value.more && (
        <Stops tab={tab} shown={loaded.value.calls.length} waiting={waiting} />
      )}
    </>
  );
}
