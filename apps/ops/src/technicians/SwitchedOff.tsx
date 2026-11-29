// Those switched off, beneath the roster (./TechniciansScreen.tsx): folded apart, its head saying how many in a line,
// a row each opening their page, where they can be switched back on.

import { Apart } from "@maneman/ui/Apart";
import { Initials } from "@maneman/ui/Initials";
import { ViewRows } from "@maneman/ui/ListRow";
import { RowHead } from "@maneman/ui/RowHead";
import { Table } from "@maneman/ui/Table";
import { SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useTableView } from "@maneman/ui/useTableView";
import type { TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useIsPhone } from "../lib/media.ts";
import { technicianPath } from "../route.ts";
import shared from "./technicians.module.css";

/** Those switched off, in a folded panel of their own: they cannot sign in, and nothing is booked on them. */
export function SwitchedOff({ list }: { list: readonly TechnicianSummary[] }) {
  const [name, city] = technicians.columns;
  const view = useTableView<TechnicianSummary>(
    list,
    [
      { label: name, sort: (row) => row.name },
      { label: city, sort: (row) => row.city ?? "" },
    ],
    { search: (row) => `${row.name} ${row.city ?? ""}` },
  );
  const phone = useIsPhone();
  return (
    <Apart id="switched-off" title={technicians.switchedOff} line={technicians.switchedOffLine(list.length)}>
      {phone ? (
        <ViewRows
          rows={view.shown}
          label={technicians.switchedOff}
          row={(technician) => ({
            key: technician.id,
            mark: <Initials name={technician.name} small />,
            title: technician.name,
            meta: technician.city ?? technicians.noCity,
            to: technicianPath(technician.id),
          })}
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((technician) => (
              <tr key={technician.id}>
                <RowHead mark={<Initials name={technician.name} small />}>
                  <OpsLink className={textLinkLook({ compact: true })} to={technicianPath(technician.id)}>
                    {technician.name}
                  </OpsLink>
                </RowHead>
                <td>{technician.city ?? <span className={shared.none}>{technicians.unknown}</span>}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <TableEnd view={view} />
    </Apart>
  );
}
