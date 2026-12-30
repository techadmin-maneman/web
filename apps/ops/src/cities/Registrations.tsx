// The GST registrations by state: a state with one here has its visits supplied from it, and invoiced under its Books
// branch; any other is supplied from the registration Books is set up with (docs/decisions/0198-cities-as-data.md).
// One is removed from its row, asked once.

import { VERBS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { ACTIONS, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { Field, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { AddForm } from "@maneman/ui/AddForm";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { cities } from "../content/cities.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import form from "@maneman/ui/forms.module.css";
import type { Cities } from "./types.ts";
import { citiesApi } from "./cities-api.ts";

const copy = cities.registrations;

interface Draft {
  readonly stateCode: string;
  readonly gstin: string;
  readonly branch: string;
}

const EMPTY: Draft = { stateCode: "", gstin: "", branch: "" };

function RegistrationEntry(props: {
  label: string;
  value: string;
  max: number;
  onChange: (text: string) => void;
  box: string;
}) {
  return (
    <Field label={props.label} className={form.field} box={props.box}>
      {(control) => (
        <TextInput
          {...control}
          width="area"
          maxLength={props.max}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

function RegistrationForm({ onAdded, onCancel }: { onAdded: () => Promise<void>; onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const edit = (change: Partial<Draft>) => {
    setDraft({ ...draft, ...change });
  };
  return (
    <AddForm
      title={copy.add}
      words={{ add: cities.form.add }}
      errors={copy.errors}
      boxes={["state_code", "gstin", "books_branch_id"]}
      send={() =>
        citiesApi.addGstRegistration({
          state_code: draft.stateCode.trim().toUpperCase(),
          gstin: draft.gstin.trim().toUpperCase(),
          books_branch_id: draft.branch.trim() === "" ? null : draft.branch.trim(),
        })
      }
      onAdded={onAdded}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <RegistrationEntry
          label={copy.stateCode}
          box="state_code"
          value={draft.stateCode}
          max={2}
          onChange={(stateCode) => {
            edit({ stateCode });
          }}
        />
        <RegistrationEntry
          label={copy.gstin}
          box="gstin"
          value={draft.gstin}
          max={15}
          onChange={(gstin) => {
            edit({ gstin });
          }}
        />
        <RegistrationEntry
          label={copy.branch}
          box="books_branch_id"
          value={draft.branch}
          max={40}
          onChange={(branch) => {
            edit({ branch });
          }}
        />
      </div>
    </AddForm>
  );
}

type Registration = Cities["registrations"][number];

const COLUMNS: readonly Column<Registration>[] = [
  { label: copy.columns.state, sort: (row) => row.state_code },
  { label: copy.columns.gstin, sort: (row) => row.gstin, width: "amount" },
  { label: copy.columns.branch, sort: (row) => row.books_branch_id ?? "", width: "amount" },
];

/** A state's registration a row, each column sorting, each removable where access allows. */
function RegistrationTable({ cities, onRemoved }: { cities: Cities; onRemoved: () => Promise<void> }) {
  const mayRemove = useAccess().mayCall("DELETE /api/gst-registrations/{state_code}");
  const view = useTableView(cities.registrations, COLUMNS);
  return (
    <>
      <TableScroll labelledBy="gst-registrations">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col">
                <VisuallyHidden>{copy.columns.remove}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((registration) => (
              <tr key={registration.state_code}>
                <RowHead>{registration.state_code}</RowHead>
                <td>{registration.gstin}</td>
                <td>{registration.books_branch_id ?? copy.noBranch}</td>
                <td className={ACTIONS}>
                  {mayRemove && (
                    <DeleteAction
                      act="gst-registration.remove"
                      beside
                      name={registration.state_code}
                      words={copy.removing}
                      send={() => citiesApi.removeGstRegistration(registration.state_code)}
                      refusal={(code) => errorText(copy.errors, { code })}
                      onDeleted={onRemoved}
                    />
                  )}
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

export function Registrations({ cities, reread }: { cities: Cities; reread: () => Promise<void> }) {
  const access = useAccess();
  const [said, say] = useSaid();
  const saved = (words: string) => async () => {
    say(words);
    await reread();
  };
  return (
    <Panel
      titleId="gst-registrations"
      title={copy.panel}
      count={cities.registrations.length}
      actions={
        access.mayCall("POST /api/gst-registrations") && (
          <DrawerButton size="small" icon={VERBS.add} label={copy.add}>
            {(close) => (
              <RegistrationForm
                onAdded={async () => {
                  close();
                  await saved(copy.added)();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )
      }
    >
      {cities.registrations.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <RegistrationTable cities={cities} onRemoved={saved(copy.removed)} />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}
