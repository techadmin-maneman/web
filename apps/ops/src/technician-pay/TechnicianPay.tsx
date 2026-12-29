// What technicians are paid for each visit, beside their salary (docs/decisions/0122-technician-pay-per-visit.md):
// Finance names the grades, sets a rate per grade and kind of visit, for every city or one, from a date, and gives
// each technician a grade. No board draws it, so its panels are laid out as Settings' are; a row opens its record
// beside the table (docs/decisions/0212-editing-in-place.md).

import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { NoValue } from "@maneman/ui/NoValue";
import { Badge } from "@maneman/ui/Badge";
import { Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { TextButton } from "@maneman/ui/TextLink";
import { classes } from "@maneman/ui/classes";
import { useLoad } from "@maneman/ui/useLoad";
import { useState } from "react";
import { type TechnicianPay as Pay } from "../api.ts";
import { technicianPay } from "../content/technician-pay.ts";
import { useAccess } from "../lib/access.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { GradeFromRow, GradeHistory } from "./GradeFrom.tsx";
import { PayRates } from "./PayRates.tsx";
import { PayStatement, StatementWaits } from "./PayStatement.tsx";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import styles from "./technician-pay.module.css";
import { Drawer } from "@maneman/ui/Drawer";
import { plainDay } from "@maneman/web-kit/plain-date";
import { technicianPayApi } from "./technician-pay-api.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = technicianPay.technicians;

type PayTechnician = Pay["technicians"][number];

/** A technician's grade from a day, with the grades they held before; with no grade, their visits are not paid. */
function GradeOf({
  pay,
  technician,
  onChanged,
}: {
  pay: Pay;
  technician: PayTechnician;
  onChanged: (pay: Pay) => void;
}) {
  return (
    <>
      <div className={form.record}>
        <GradeFromRow
          pay={pay}
          technicianId={technician.id}
          mayChange={useAccess().mayCall("POST /api/technician-pay/technicians/{id}")}
          onSaved={onChanged}
        />
      </div>
      <GradeHistory pay={pay} technicianId={technician.id} />
    </>
  );
}

/** A grade set to start later, beneath the one held today. */
function LaterGrade({ pay, technician }: { pay: Pay; technician: PayTechnician }) {
  const next = pay.grade_history
    .filter((each) => each.technician_id === technician.id && each.effective_from > pay.today)
    .at(-1);
  if (next === undefined) return null;
  const name = pay.grades.find((grade) => grade.id === next.grade_id)?.name ?? technicianPay.grading.none;
  return (
    <span className={typeLook("secondary", styles.later)}>
      {technicianPay.grading.later(name, plainDay(next.effective_from))}
    </span>
  );
}

/** A technician's grade by its name, or none. */
const gradeName = (pay: Pay, technician: PayTechnician) =>
  pay.grades.find((each) => each.id === technician.grade_id)?.name ?? null;

/** Each technician a row, sorting by name, city or grade, narrowed by city and by grade. */
function PayTable({ pay, onOpen }: { pay: Pay; onOpen: (id: string) => void }) {
  const columns: readonly Column<PayTechnician>[] = [
    { label: copy.name, sort: (row) => row.name },
    { label: copy.city, sort: (row) => row.city ?? "", choice: (row) => row.city ?? copy.noCity, width: "short" },
    {
      label: copy.grade,
      sort: (row) => gradeName(pay, row) ?? "",
      choice: (row) => gradeName(pay, row) ?? copy.noGrade,
      width: "short",
    },
  ];
  const view = useTableView(pay.technicians, columns, { search: (row) => row.name });
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="pay-technicians">
        <Table className={classes(styles.table, styles.people)}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((technician) => (
              <tr key={technician.id}>
                <th scope="row">
                  <TextButton
                    compact
                    aria-label={copy.open(technician.name)}
                    onClick={() => {
                      onOpen(technician.id);
                    }}
                  >
                    {technician.name}
                  </TextButton>
                </th>
                <td>{technician.city ?? <NoValue />}</td>
                {/* With no grade, a warning: nothing they do is paid until they have one. */}
                <td>
                  {gradeName(pay, technician) ?? <Badge tone={STATE_TONES.technician.no_grade}>{copy.noGrade}</Badge>}
                  <LaterGrade pay={pay} technician={technician} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

function PayTechnicians({ pay, onChanged }: { pay: Pay; onChanged: (pay: Pay) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const opened = pay.technicians.find((technician) => technician.id === open);
  return (
    <Panel titleId="pay-technicians" title={copy.title}>
      {pay.technicians.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <PayTable pay={pay} onOpen={setOpen} />
      )}
      {opened !== undefined && (
        <Drawer
          title={opened.name}
          onClose={() => {
            setOpen(null);
          }}
        >
          <GradeOf pay={pay} technician={opened} onChanged={onChanged} />
        </Drawer>
      )}
    </Panel>
  );
}

/**
 * Technician pay, in its two places: the grades, their rates and each technician's grade, which Settings holds; and
 * the month's statements, which Money holds.
 */
export function TechnicianPay({ part }: { readonly part: "grades" | "statements" }) {
  const [loaded, retry, setChanged] = useLoad(technicianPayApi.technicianPay);
  const mayAdd = useAccess().mayCall("POST /api/technician-pay/grades");

  if (loaded.state !== "loaded") {
    if (part === "statements") return <StatementWaits loaded={loaded} onRetry={retry} />;
    return (
      <Panel titleId="pay-rates" title={technicianPay.rates.title}>
        <WaitingAction loaded={loaded} label={technicianPay.rates.addGrade} may={mayAdd} />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const pay = loaded.value;
  if (part === "statements") return <PayStatement pay={pay} />;
  return (
    <>
      <PayRates pay={pay} mayAdd={mayAdd} onChanged={setChanged} />
      <PayTechnicians pay={pay} onChanged={setChanged} />
    </>
  );
}
