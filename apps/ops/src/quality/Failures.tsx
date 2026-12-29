// Failure rates on the Quality page (docs/decisions/0188-failure-rates-and-value-at-risk.md): the pieces fitted in the
// last year and how many failed, grouped one way at a time over the rate of them all, a group failing above it marked;
// by reason, of all of them, how many failed for each (docs/decisions/0273-why-a-hair-system-failed.md).

import { failureRatePercent } from "@rules/policy/stock-quality.ts";
import type { Success } from "@maneman/web-kit/api";
import { sumOf } from "@maneman/web-kit/figures";
import { codeWhole, dotsKept, keptWhole } from "@maneman/web-kit/kept-whole";
import { Badge } from "@maneman/ui/Badge";
import { Panel } from "@maneman/ui/Panel";
import { Field, Select } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { ListTotal, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView } from "@maneman/ui/useTableView";
import type { Loaded } from "@maneman/ui/useLoad";
import { useState } from "react";
import type { paths } from "../api-schema.ts";
import { quality as copy } from "../content/quality.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { NoValue } from "@maneman/ui/NoValue";
import { seesEveryPlace } from "./Recall.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

export type Rates = Success<paths["/api/quality/failures"]["get"]>;
type Way = "code" | "lot" | "supplier" | "technician" | "reason";

const WAYS: readonly Way[] = ["code", "lot", "supplier", "technician", "reason"];

const groupsOf = (rates: Rates, way: Way) =>
  ({
    code: rates.by_code,
    lot: rates.by_lot,
    supplier: rates.by_supplier,
    technician: rates.by_technician,
    reason: rates.by_reason,
  })[way];

/** Every piece fitted, which its stock code alone always names: a lot, a supplier or a technician may not be known. */
export function allFitted(rates: Rates) {
  const fitted = sumOf(rates.by_code, (group) => group.fitted);
  const failed = sumOf(rates.by_code, (group) => group.failed);
  return { fitted, failed, rate: failureRatePercent(failed, fitted) };
}

/** The way the rates are grouped, in the panel's head beside its title: by supplier only over every place. */
function WayChoice({ way, onWay }: { way: Way; onWay: (way: Way) => void }) {
  const everywhere = seesEveryPlace(useAccess());
  return (
    <Field label={copy.failuresBy} labelHidden>
      {(control) => (
        <Select
          {...control}
          pill
          width="choice"
          value={way}
          onChange={(event) => {
            onWay(event.target.value as Way);
          }}
        >
          {WAYS.filter((each) => everywhere || each !== "supplier").map((each) => (
            <option key={each} value={each}>
              {copy.ways[each]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

type Group = Rates["by_code"][number];

/**
 * Whether a group fails more than the rest, once enough of it were fitted to say. A reason's rate is a share of the
 * failures of all, never above them.
 */
const aboveIn = (rates: Rates, way: Way, all: number | null) => (group: Group) =>
  way !== "reason" && all !== null && group.fitted >= rates.fewest_fitted && (group.rate_percent ?? 0) > all;

const rateOf = (rate: number | null) => (rate === null ? <NoValue /> : copy.rate(rate));

function GroupTable({ rates, way }: { rates: Rates; way: Way }) {
  const [, fitted, failed, rate] = copy.failureColumns;
  const all = allFitted(rates);
  const isAbove = aboveIn(rates, way, all.rate);
  const view = useTableView(groupsOf(rates, way), [
    { label: copy.ways[way], sort: (group: Group) => group.name },
    {
      label: fitted,
      sort: (group: Group) => group.fitted,
      total: () => String(all.fitted),
      figure: true,
      width: "count",
    },
    {
      label: failed,
      sort: (group: Group) => group.failed,
      total: () => String(all.failed),
      figure: true,
      width: "count",
    },
    {
      label: rate,
      sort: (group: Group) => group.rate_percent ?? -1,
      total: () => (all.rate === null ? "" : copy.rate(all.rate)),
      figure: true,
      width: "count",
    },
  ]);
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        <ViewRows
          rows={view.shown}
          label={copy.failures}
          row={(group) => ({
            key: group.name,
            title: codeWhole(dotsKept(keptWhole(group.name))),
            meta: copy.failedOf(group.failed, group.fitted),
            end: rateOf(group.rate_percent),
            endTone: isAbove(group) ? STATE_TONES.limit.over : "plain",
            endFigure: true,
          })}
        />
        <ListTotal view={view} label={copy.allFitted} />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((group) => (
            <tr key={group.name}>
              <RowHead>{dotsKept(keptWhole(group.name))}</RowHead>
              <td className={FIGURE}>{group.fitted}</td>
              <td className={FIGURE}>{group.failed}</td>
              <td className={FIGURE}>
                {isAbove(group) ? (
                  <Badge tone={STATE_TONES.limit.over}>{rateOf(group.rate_percent)}</Badge>
                ) : (
                  rateOf(group.rate_percent)
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <TableTotal view={view} label={copy.allFitted} />
      </Table>
      <TableEnd view={view} />
    </>
  );
}

export function FailuresPanel({ loaded, onRetry }: { loaded: Loaded<Rates>; onRetry: () => void }) {
  const [way, setWay] = useState<Way>("code");
  const rates = loaded.state === "loaded" ? loaded.value : null;
  const any = rates !== null && rates.by_code.length > 0;
  return (
    <Panel titleId="quality-failures" title={copy.failures} actions={any && <WayChoice way={way} onWay={setWay} />}>
      <Note>{copy.failuresPeriod}</Note>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={onRetry} requestId={loaded.requestId} />}
      {rates !== null && !any && <EmptyState look="panel" line={copy.noFailures} />}
      {any && <GroupTable key={way} rates={rates} way={way} />}
    </Panel>
  );
}
