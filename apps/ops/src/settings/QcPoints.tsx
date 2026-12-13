// The checks on a hair system that arrives, beneath Settings › Purchasing (docs/decisions/0169-supplier-claims.md): each
// a row that opens its record, where it is renamed and switched on or off, and deleted while no claim names it
// (docs/decisions/0283-changed-and-deleted-while-unused.md). A claim keeps the names as they read when drafted.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { AddForm } from "@maneman/ui/AddForm";
import {
  ChosenActions,
  ChooseHead,
  ChooseRow,
  deletingChosen,
  useChoosing,
  type ChosenAction,
} from "@maneman/ui/ChosenActions";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Field, TextInput } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { ChoiceRow, TextRow } from "@maneman/ui/RecordRows";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { columnWidth, RowOpener, Table } from "@maneman/ui/Table";
import { Toast } from "@maneman/ui/Toast";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { errorText } from "@maneman/web-kit/refusal";
import form from "@maneman/ui/forms.module.css";
import { useState } from "react";
import type { Success } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import { purchasing } from "../content/purchasing.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { qcPointsApi } from "./qc-points-api.ts";

const copy = purchasing.points;

/** How often the list is read again while it is in view. */
const EVERY_MS = 10 * 60_000;

type QcPoint = Success<paths["/api/qc-points"]["get"]>["points"][number];

function AddPoint({ onAdded }: { readonly onAdded: () => Promise<void> }) {
  const [name, setName] = useState("");
  return (
    <DrawerButton icon={ACTION_ICONS.plus} label={copy.add}>
      {(close) => (
        <AddForm
          title={copy.add}
          words={{ add: copy.addButton }}
          errors={copy.errors}
          boxes={["name"]}
          send={() => qcPointsApi.add(name.trim())}
          onAdded={async () => {
            close();
            await onAdded();
          }}
          onCancel={close}
        >
          <div className={form.fields}>
            <Field label={copy.name} className={form.field} box="name">
              {(control) => (
                <TextInput
                  {...control}
                  maxLength={40}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                  }}
                />
              )}
            </Field>
          </div>
        </AddForm>
      )}
    </DrawerButton>
  );
}

/** A check renamed or switched on or off from its record's row, then the list read again; the words of a refusal. */
async function saveQcPoint(
  { point, reread }: { readonly point: QcPoint; readonly reread: () => Promise<void> },
  change: Partial<{ name: string; checked: boolean }>,
): Promise<string | null> {
  const answer = await qcPointsApi.change(point.id, { name: point.name, checked: point.checked, ...change });
  if (!answer.ok) return errorText(copy.errors, answer);
  await reread();
  return null;
}

/** A check's record: its name and whether it is made, each changed where it reads; Delete while no claim names it. */
function PointRecord(props: {
  readonly point: QcPoint;
  readonly mayChange: boolean;
  /** Reads the list again, so the record and its row show what was saved. */
  readonly reread: () => Promise<void>;
  readonly onDeleted: () => void;
}) {
  const { point, mayChange } = props;
  return (
    <>
      <div className={form.record}>
        <TextRow
          label={copy.name}
          value={point.name}
          maxLength={40}
          mayChange={mayChange}
          save={(typed) => saveQcPoint(props, { name: typed.trim() })}
        />
        <ChoiceRow
          label={copy.checked}
          value={point.checked ? "yes" : "no"}
          choices={[
            ["yes", copy.yes],
            ["no", copy.no],
          ]}
          mayChange={mayChange}
          save={(said) => saveQcPoint(props, { checked: said === "yes" })}
        />
      </div>
      {mayChange && (
        <div className={form.recordFoot}>
          {point.deletable ? (
            <DeleteAction
              name={point.name}
              send={() => qcPointsApi.delete(point.id)}
              refusal={(code) => errorText(copy.errors, { code })}
              onDeleted={props.onDeleted}
            />
          ) : (
            <Note>{copy.inUse}</Note>
          )}
        </div>
      )}
    </>
  );
}

/** The checks chosen are deleted one by one, those no claim names. */
const deletingPoints = (onDone: () => Promise<void>): ChosenAction<QcPoint> => ({
  ...deletingChosen((point: QcPoint) => point.name),
  reaches: (point) => point.deletable,
  send: (point) => qcPointsApi.delete(point.id),
  refusal: (code) => errorText(copy.errors, { code }),
  onDone,
});

/** The checks, a row each, several deleted together at a desk. */
function PointsTable(props: {
  readonly points: readonly QcPoint[];
  readonly mayDelete: boolean;
  readonly reread: () => Promise<void>;
  readonly onOpen: (id: string) => void;
}) {
  const phone = useIsPhone();
  const actions = props.mayDelete && !phone ? [deletingPoints(props.reread)] : [];
  const choosing = useChoosing(props.points, (point) => point.id, actions);
  return (
    <>
      <ChosenActions choosing={choosing} />
      <Table>
        <thead>
          <tr>
            <ChooseHead choosing={choosing} />
            <th scope="col">{copy.columns.name}</th>
            <th scope="col" className={columnWidth("short")}>
              {copy.columns.checked}
            </th>
          </tr>
        </thead>
        <tbody>
          {props.points.map((point) => (
            <tr key={point.id}>
              <ChooseRow choosing={choosing} row={point} name={point.name} />
              <RowHead>
                <RowOpener
                  onOpen={() => {
                    props.onOpen(point.id);
                  }}
                >
                  {point.name}
                </RowOpener>
              </RowHead>
              <td>{point.checked ? copy.yes : copy.no}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}

/** Each check, in order, with whether it is made; a row opens its record. */
export function QcPoints() {
  const { loaded, reread, retry } = useLiveLoad(qcPointsApi.points, EVERY_MS);
  const access = useAccess();
  const [opened, setOpened] = useState<string | null>(null);
  const [said, say] = useSaid();
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const points = loaded.value.points;
  const open = points.find((point) => point.id === opened);
  return (
    <Panel
      titleId="qc-points"
      title={copy.panel}
      count={points.length}
      actions={
        access.mayCall("POST /api/qc-points") && (
          <AddPoint
            onAdded={async () => {
              say(copy.added);
              await reread();
            }}
          />
        )
      }
    >
      <PointsTable
        points={points}
        mayDelete={access.mayCall("DELETE /api/qc-points/{id}")}
        reread={reread}
        onOpen={(id) => {
          say(null);
          setOpened(id);
        }}
      />
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {open !== undefined && (
        <FormDrawer
          title={open.name}
          onClose={() => {
            setOpened(null);
          }}
        >
          <PointRecord
            point={open}
            mayChange={access.mayCall("PATCH /api/qc-points/{id}")}
            reread={reread}
            onDeleted={() => {
              setOpened(null);
              say(copy.deleted);
              void reread();
            }}
          />
        </FormDrawer>
      )}
    </Panel>
  );
}
