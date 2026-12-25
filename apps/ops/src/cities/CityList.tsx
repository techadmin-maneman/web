// Our cities: each with its state, its zone, its technicians and whether we serve it, warned where it is served with
// none. A row opens its record beside the list, where each value, and each rule the city sets for itself, changes where
// it reads (docs/decisions/0212-editing-in-place.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Notice } from "@maneman/ui/Notice";
import { Toast } from "@maneman/ui/Toast";
import { PageActions } from "../frame/PageHead.tsx";
import { Panel } from "@maneman/ui/Panel";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { Badge } from "@maneman/ui/Badge";
import { TextButton } from "@maneman/ui/TextLink";
import { useState } from "react";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { RowHead } from "@maneman/ui/RowHead";
import { dotted } from "@maneman/web-kit/kept-whole";
import { cities as words } from "../content/cities.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { AddCity } from "./CityForm.tsx";
import { CityRecord } from "./CityRecord.tsx";
import type { Cities, City } from "./types.ts";

const copy = words.list;

/** A city's standing in its tone: served is done; served with nobody to send is to act on; the rest are quiet. */
function Status({ city }: { city: City }) {
  if (!city.active) return <Badge tone="neutral">{copy.hidden}</Badge>;
  if (!city.served) return <Badge tone="neutral">{copy.notServed}</Badge>;
  if (city.technicians === 0) return <Badge tone="warning">{copy.noTechnician}</Badge>;
  return <Badge tone="done">{copy.served}</Badge>;
}

/** A city's standing in words, as its badge says it: the list sorts and narrows by it. */
function standingOf(city: City): string {
  if (!city.active) return copy.hidden;
  if (!city.served) return copy.notServed;
  return city.technicians === 0 ? copy.noTechnician : copy.served;
}

/** As the table narrows, a city's zone goes beneath its state, then the two beneath its name. */
const ZONE = "first";
const STATE = "second";

/** "Haryana (06)": a state and its code for GST. */
const stateWords = (city: City): string =>
  city.state === null ? copy.noState : `${city.state} (${city.state_code ?? ""})`;

const COLUMNS: readonly Column<City>[] = [
  { label: copy.columns.city, sort: (city) => city.name },
  {
    label: copy.columns.state,
    sort: (city) => city.state ?? "",
    choice: (city) => city.state ?? copy.noState,
    width: "amount",
    givesWay: STATE,
  },
  {
    label: copy.columns.zone,
    sort: (city) => city.zone ?? "",
    choice: (city) => city.zone ?? copy.noZone,
    width: "short",
    givesWay: ZONE,
  },
  {
    label: copy.columns.technicians,
    sort: (city) => city.technicians,
    total: (cities) => quantity(sumOf(cities, (city) => city.technicians)),
    figure: true,
    width: "count",
  },
  {
    label: copy.columns.activeClients,
    sort: (city) => city.active_clients,
    total: (cities) => quantity(sumOf(cities, (city) => city.active_clients)),
    figure: true,
    width: "count",
  },
  { label: copy.columns.status, sort: standingOf, choice: standingOf, width: "state" },
];

function CityTable({ cities, onOpen }: { cities: Cities; onOpen: (name: string) => void }) {
  const view = useTableView(cities.cities, COLUMNS, { search: (city) => `${city.name} ${city.state ?? ""}` });
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={copy.panel}
          row={(city) => ({
            key: city.name,
            title: city.name,
            meta: dotted(city.state ?? copy.noState, city.zone ?? copy.noZone),
            end: standingOf(city),
            endTone: city.served && city.active && city.technicians === 0 ? "warning" : "muted",
            label: copy.open(city.name),
            onClick: () => {
              onOpen(city.name);
            },
          })}
        />
        <ListTotal view={view} />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="cities">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((city) => (
              <tr key={city.name}>
                <RowHead>
                  <TextButton
                    compact
                    aria-label={copy.open(city.name)}
                    onClick={() => {
                      onOpen(city.name);
                    }}
                  >
                    {city.name}
                  </TextButton>
                  <CellDetail once={STATE}>{dotted(stateWords(city), city.zone ?? copy.noZone)}</CellDetail>
                </RowHead>
                <td className={givesWay(STATE)}>
                  {stateWords(city)}
                  <CellDetail once={ZONE}>{city.zone ?? copy.noZone}</CellDetail>
                </td>
                <td className={givesWay(ZONE)}>{city.zone ?? copy.noZone}</td>
                <td className={FIGURE}>{city.technicians}</td>
                <td className={FIGURE}>{quantity(city.active_clients)}</td>
                <td>
                  <Status city={city} />
                </td>
              </tr>
            ))}
          </tbody>
          <TableTotal view={view} />
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** The cities that take bookings with no technician to send, named above the list. */
function NoTechnicians({ cities }: { cities: Cities }) {
  const names = cities.cities
    .filter((city) => city.served && city.active && city.technicians === 0)
    .map((city) => city.name);
  return names.length === 0 ? null : <Notice tone="warning">{copy.noTechnicians(names)}</Notice>;
}

export function CityList({ cities, reread }: { cities: Cities; reread: () => Promise<void> }) {
  const mayAdd = useAccess().mayCall("POST /api/cities");
  const [open, setOpen] = useState<string | null>(null);
  /** The name a city open had before it was renamed, until the list is read again under the new one. */
  const [was, setWas] = useState<string | null>(null);
  const [said, say] = useSaid();
  const opened = cities.cities.find((city) => city.name === open) ?? cities.cities.find((city) => city.name === was);
  return (
    <>
      <PageActions>
        {mayAdd && (
          <DrawerButton icon={ACTION_ICONS.plus} variant="primary" label={copy.add}>
            {(close) => (
              <AddCity
                zones={cities.zones}
                onAdded={async () => {
                  say(words.form.added);
                  close();
                  await reread();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )}
      </PageActions>
      <NoTechnicians cities={cities} />
      <Panel titleId="cities" title={copy.panel} count={cities.cities.length}>
        <CityTable
          cities={cities}
          onOpen={(name) => {
            say(null);
            setWas(null);
            setOpen(name);
          }}
        />
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {opened !== undefined && (
          <FormDrawer
            title={opened.name}
            onClose={() => {
              setOpen(null);
              setWas(null);
            }}
          >
            <CityRecord
              city={opened}
              cities={cities}
              reread={reread}
              onRenamed={(name) => {
                setWas(opened.name);
                setOpen(name);
              }}
              onDeleted={() => {
                setOpen(null);
                setWas(null);
                say(words.form.deleted);
                void reread();
              }}
            />
          </FormDrawer>
        )}
      </Panel>
    </>
  );
}
