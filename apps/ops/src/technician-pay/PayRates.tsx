// What each grade is paid for each kind of visit, for every city or one (docs/decisions/0122-technician-pay-per-visit.md).
// A city with no rate of its own shows every city's, marked; a rate set to start later shows beneath the one in force.
// A grade's row opens its record beside the table, where its name and its rates change where they read.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Toast } from "@maneman/ui/Toast";
import { PageActions } from "../frame/PageHead.tsx";
import { Panel } from "@maneman/ui/Panel";
import { columnWidth, Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { classes } from "@maneman/ui/classes";
import { useState } from "react";
import { type TechnicianPay } from "../api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { technicianPay } from "../content/technician-pay.ts";
import { useCity } from "../lib/city.ts";
import { useSaid } from "../lib/said.ts";
import { AddGrade, GradeRecord } from "./PayForms.tsx";
import { rateLines } from "./pay-rates.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./technician-pay.module.css";
import styles from "./pay-rates.module.css";
import { NoValue } from "@maneman/ui/NoValue";

const copy = technicianPay.rates;

type Grade = TechnicianPay["grades"][number];

/** A cell's rate now, each to come on a line beneath it; NoValue where it pays none and none is to come. */
function RateLines({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return <NoValue />;
  return lines.map((line, index) =>
    index === 0 ? (
      line
    ) : (
      <span key={line} className={typeLook("secondary", styles.later)}>
        {line}
      </span>
    ),
  );
}

function GradeRow(props: { pay: TechnicianPay; city: string | null; grade: Grade; onOpen: () => void }) {
  const { pay, grade, city } = props;
  return (
    <tr>
      <th scope="row" className={shared.grade}>
        <TextButton compact aria-label={copy.open(grade.name)} onClick={props.onOpen}>
          {grade.name}
        </TextButton>
      </th>
      <td className={shared.figure}>{grade.technicians}</td>
      {pay.kinds.map((kind) => (
        <td key={kind} className={shared.figure}>
          <RateLines lines={rateLines(pay, { grade: grade.id, kind, city })} />
        </td>
      ))}
    </tr>
  );
}

function RatesTable(props: { pay: TechnicianPay; city: string | null; onOpen: (id: string) => void }) {
  const { pay } = props;
  return (
    <TableScroll labelledBy="pay-rates">
      <Table className={classes(shared.table, styles.rates)}>
        <thead>
          <tr>
            <th scope="col">{copy.grade}</th>
            <th scope="col" className={classes(shared.figure, columnWidth("count"))}>
              {copy.technicians}
            </th>
            {pay.kinds.map((kind) => (
              <th key={kind} scope="col" className={classes(shared.figure, columnWidth("amount"))}>
                {technicianPay.kinds[kind]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pay.grades.map((grade) => (
            <GradeRow
              key={grade.id}
              pay={pay}
              city={props.city}
              grade={grade}
              onOpen={() => {
                props.onOpen(grade.id);
              }}
            />
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

export function PayRates(props: { pay: TechnicianPay; mayAdd: boolean; onChanged: (pay: TechnicianPay) => void }) {
  const { pay } = props;
  // The rates for the city chosen in the header (ADR 0225), every city's standing in where it has none of its own.
  const { city: shown } = useCity();
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const opened = pay.grades.find((grade) => grade.id === open);
  return (
    <>
      <PageActions>
        {props.mayAdd && (
          <DrawerButton icon={ACTION_ICONS.plus} variant="primary" label={copy.addGrade}>
            {(close) => (
              <AddGrade
                onAdded={(next) => {
                  props.onChanged(next);
                  say(technicianPay.done.saved);
                  close();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )}
      </PageActions>
      <Panel titleId="pay-rates" title={copy.title}>
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {pay.grades.length === 0 ? (
          <EmptyState look="panel" line={copy.none} />
        ) : (
          <>
            <RatesTable
              pay={pay}
              city={shown}
              onOpen={(id) => {
                say(null);
                setOpen(id);
              }}
            />
          </>
        )}
        {opened !== undefined && (
          <FormDrawer
            title={opened.name}
            onClose={() => {
              setOpen(null);
            }}
          >
            <GradeRecord
              pay={pay}
              grade={opened}
              city={shown}
              onSaved={props.onChanged}
              onDeleted={(next) => {
                props.onChanged(next);
                setOpen(null);
                say(technicianPay.done.deleted);
              }}
            />
          </FormDrawer>
        )}
      </Panel>
    </>
  );
}
