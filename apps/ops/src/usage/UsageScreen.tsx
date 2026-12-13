// Operations · Usage (docs/decisions/0186-usage-and-shrinkage.md): over the last weeks, each technician's consumables
// against what their visits were expected to use, each opened to its items; and each place's losses, the flagged first.

import { Badge } from "@maneman/ui/Badge";
import type { Success } from "@maneman/web-kit/api";
import { Panel } from "@maneman/ui/Panel";
import { TextButton } from "@maneman/ui/TextLink";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { FIGURE, Table } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { useLoad } from "@maneman/ui/useLoad";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";
import { useState } from "react";
import type { paths } from "../api-schema.ts";
import form from "@maneman/ui/forms.module.css";
import { usage as copy } from "../content/usage.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { RowHead } from "@maneman/ui/RowHead";
import { usageApi } from "./usage-api.ts";
import { NoValue } from "@maneman/ui/NoValue";

type Usage = Success<paths["/api/stock/usage"]["get"]>;
type Technician = Usage["technicians"][number];

const loadUsage = () => usageApi.usage();

/** "+30%" and "12%", or NoValue where there is nothing to measure by. */
const overOf = (percent: number | null) => (percent === null ? <NoValue /> : copy.over(percent));
const percentOf = (percent: number | null) => (percent === null ? <NoValue /> : copy.percent(percent));

type Item = Technician["items"][number];
type Place = Usage["places"][number];

/** A table's heads that sort, with nothing of its own beside them. */
function SortedHead<Row>({ view }: { view: TableView<Row> }) {
  return (
    <thead>
      <tr>
        <SortHeads view={view} />
      </tr>
    </thead>
  );
}

const [itemHead, itemExpected, itemUsed, itemOver] = copy.itemColumns;

function Items({ technician }: { technician: Technician }) {
  const view = useTableView(technician.items, [
    { label: itemHead, sort: (item: Item) => item.name },
    { label: itemExpected, sort: (item: Item) => item.expected, figure: true, width: "count" },
    { label: itemUsed, sort: (item: Item) => item.used, figure: true, width: "count" },
    { label: itemOver, sort: (item: Item) => item.over_percent ?? -Infinity, figure: true, width: "count" },
  ]);
  return (
    <Table>
      <SortedHead view={view} />
      <tbody>
        {view.shown.map((item) => (
          <tr key={item.consumable_code}>
            <RowHead>{keptWhole(item.name)}</RowHead>
            <td className={FIGURE}>{quantity(item.expected)}</td>
            <td className={FIGURE}>{quantity(item.used)}</td>
            <td className={FIGURE}>{overOf(item.over_percent)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

const [techHead, visitsHead, expectedHead, usedHead, overHead] = copy.technicianColumns;

const TECHNICIAN_COLUMNS: readonly Column<Technician>[] = [
  { label: techHead, sort: (row) => row.name },
  {
    label: visitsHead,
    sort: (row) => row.visits,
    total: (rows) => quantity(sumOf(rows, (row) => row.visits)),
    figure: true,
    width: "count",
  },
  {
    label: expectedHead,
    sort: (row) => row.expected_value,
    total: (rows) => roundRupees(sumOf(rows, (row) => row.expected_value)),
    figure: true,
    width: "amount",
  },
  {
    label: usedHead,
    sort: (row) => row.used_value,
    total: (rows) => roundRupees(sumOf(rows, (row) => row.used_value)),
    figure: true,
    width: "amount",
  },
  { label: overHead, sort: (row) => row.over_percent ?? -Infinity, figure: true, width: "count" },
];

function TechnicianTable({ usage, onOpen }: { usage: Usage; onOpen: (id: string) => void }) {
  const view = useTableView(usage.technicians, TECHNICIAN_COLUMNS, { search: (row) => row.name });
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      {phone ? (
        <ViewRows
          rows={view.shown}
          label={copy.technicians}
          row={(technician) => ({
            key: technician.technician_id,
            title: technician.name,
            meta: [copy.phone.visits(technician.visits), technician.flagged ? copy.flagged : null]
              .filter((part) => part !== null)
              .join(" · "),
            end: overOf(technician.over_percent),
            endTone: technician.flagged ? "warning" : "plain",
            // With no item expected or used there is nothing to open.
            ...(technician.items.length > 0 && {
              label: copy.items(technician.name),
              onClick: () => {
                onOpen(technician.technician_id);
              },
            }),
          })}
        />
      ) : (
        <Table>
          <SortedHead view={view} />
          <tbody>
            {view.shown.map((technician) => (
              <tr key={technician.technician_id}>
                <RowHead meta={technician.flagged ? copy.flagged : undefined}>
                  {technician.items.length === 0 ? (
                    technician.name
                  ) : (
                    <TextButton
                      compact
                      aria-label={copy.items(technician.name)}
                      onClick={() => {
                        onOpen(technician.technician_id);
                      }}
                    >
                      {technician.name}
                    </TextButton>
                  )}
                </RowHead>
                <td className={FIGURE}>{technician.visits}</td>
                <td className={FIGURE}>{roundRupees(technician.expected_value)}</td>
                <td className={FIGURE}>{roundRupees(technician.used_value)}</td>
                <td className={FIGURE}>
                  {/* Flagged, the figure is a pill in the warning's tone, as the redesign draws it. */}
                  {technician.flagged ? (
                    <Badge tone="warning">{overOf(technician.over_percent)}</Badge>
                  ) : (
                    overOf(technician.over_percent)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <TableTotal view={view} />
        </Table>
      )}
      {phone && <ListTotal view={view} />}
      <TableEnd view={view} />
    </>
  );
}

function Technicians({ usage }: { usage: Usage }) {
  const [open, setOpen] = useState<string | null>(null);
  const opened = usage.technicians.find((technician) => technician.technician_id === open);
  return (
    <Panel titleId="usage-technicians" title={copy.technicians}>
      {usage.technicians.length === 0 ? (
        <EmptyState look="panel" line={copy.noTechnicians} />
      ) : (
        <>
          <TechnicianTable usage={usage} onOpen={setOpen} />
        </>
      )}
      {opened !== undefined && (
        <FormDrawer
          title={copy.items(opened.name)}
          onClose={() => {
            setOpen(null);
          }}
        >
          <Items technician={opened} />
        </FormDrawer>
      )}
    </Panel>
  );
}

const [placeHead, leftHead, lostHead, shrinkHead, writeOffsHead, countsHead] = copy.placeColumns;

const PLACE_COLUMNS: readonly Column<Place>[] = [
  { label: placeHead, sort: (row) => row.place },
  {
    label: leftHead,
    sort: (row) => row.left_value,
    total: (rows) => roundRupees(sumOf(rows, (row) => row.left_value)),
    figure: true,
    width: "amount",
  },
  {
    label: lostHead,
    sort: (row) => row.lost_value,
    total: (rows) => roundRupees(sumOf(rows, (row) => row.lost_value)),
    figure: true,
    width: "amount",
  },
  { label: shrinkHead, sort: (row) => row.shrinkage_percent ?? -1, figure: true, width: "count" },
  {
    label: writeOffsHead,
    sort: (row) => row.write_offs,
    total: (rows) => quantity(sumOf(rows, (row) => row.write_offs)),
    figure: true,
    width: "count",
  },
  { label: countsHead, sort: (row) => row.count_accuracy_percent ?? -1, figure: true, width: "count" },
];

function PlaceTable({ usage }: { usage: Usage }) {
  const view = useTableView(usage.places, PLACE_COLUMNS, { search: (row) => row.place });
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={view} label={copy.findPlace} />
      {phone ? (
        <ViewRows
          rows={view.shown}
          label={copy.places}
          row={(place) => ({
            key: place.place_id,
            title: place.place,
            meta: [copy.phone.lost(roundRupees(place.lost_value)), place.flagged ? copy.flagged : null]
              .filter((part) => part !== null)
              .join(" · "),
            end: percentOf(place.shrinkage_percent),
            endTone: place.flagged ? "warning" : "plain",
          })}
        />
      ) : (
        <Table>
          <SortedHead view={view} />
          <tbody>
            {view.shown.map((place) => (
              <tr key={place.place_id}>
                <RowHead meta={place.flagged ? copy.flagged : undefined}>{place.place}</RowHead>
                <td className={FIGURE}>{roundRupees(place.left_value)}</td>
                <td className={FIGURE}>{roundRupees(place.lost_value)}</td>
                <td className={FIGURE}>{percentOf(place.shrinkage_percent)}</td>
                <td className={FIGURE}>{place.write_offs}</td>
                <td className={FIGURE}>{percentOf(place.count_accuracy_percent)}</td>
              </tr>
            ))}
          </tbody>
          <TableTotal view={view} />
        </Table>
      )}
      {phone && <ListTotal view={view} />}
      <TableEnd view={view} />
    </>
  );
}

function Places({ usage }: { usage: Usage }) {
  return (
    <Panel titleId="usage-places" title={copy.places}>
      {usage.places.length === 0 ? <EmptyState look="panel" line={copy.noPlaces} /> : <PlaceTable usage={usage} />}
    </Panel>
  );
}

export function UsageScreen() {
  const [loaded, retry] = useLoad(loadUsage);
  useHeaderSub(loaded.state === "loaded" ? copy.since(loaded.value.since) : undefined);
  return (
    <>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <div className={form.screen}>
          <Technicians usage={loaded.value} />
          <Places usage={loaded.value} />
        </div>
      )}
    </>
  );
}
