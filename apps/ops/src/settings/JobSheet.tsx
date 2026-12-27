// Settings, Job sheet (docs/decisions/0087-consumables-and-stock.md): the technician's checklists, why a job is left
// partly done, why a client does not go ahead (ADR 0149), why a hair system was not fitted (ADR 0270) and why one
// failed (ADR 0273). A phone keeps the list it got with the job and an item taken off is kept, so older records still
// read. Until ops save a list, src/config/job-sheet.ts's stands.

import { Panel } from "@maneman/ui/Panel";
import { Field, Select } from "@maneman/ui/Field";
import { Stack } from "@maneman/ui/Layout";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { useState } from "react";
import { type JobSheet as Sheet, type VisitType } from "../api.ts";
import { dispatch } from "../content.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { ListEditor, ListRead } from "./ListEditor.tsx";
import { settingsApi } from "./settings-api.ts";

const copy = settings.jobSheet;

const typeName = (type: keyof typeof dispatch.typeNames) => dispatch.typeNames[type];

type EditorProps = Parameters<typeof ListEditor>[0];

/** One of the sheet's lists of reasons: to read, or to change where the caller may. */
function Reasons(
  props: Pick<EditorProps, "id" | "title" | "list" | "most" | "longest" | "send" | "onSaved"> & {
    mayChange: boolean;
  },
) {
  const { mayChange, ...list } = props;
  if (!mayChange) return <ListRead title={list.title} list={list.list} />;
  return <ListEditor {...list} itemLabel={copy.reason} addLabel={copy.addReason} />;
}

/** The sheet's lists of reasons, each with the call that saves it. */
const REASON_LISTS = [
  {
    id: "partial-reasons",
    title: copy.reasons,
    list: "partial_reasons",
    most: "max_partial_reasons",
    call: "POST /api/job-sheet/partial-reasons",
    send: settingsApi.setPartialReasons,
  },
  {
    id: "lost-reasons",
    title: copy.lostReasons,
    list: "lost_reasons",
    most: "max_lost_reasons",
    call: "POST /api/job-sheet/lost-reasons",
    send: settingsApi.setLostReasons,
  },
  {
    id: "not-fitted-reasons",
    title: copy.notFittedReasons,
    list: "not_fitted_reasons",
    most: "max_not_fitted_reasons",
    call: "POST /api/job-sheet/not-fitted-reasons",
    send: settingsApi.setNotFittedReasons,
  },
  {
    id: "failure-reasons",
    title: copy.failureReasons,
    list: "failure_reasons",
    most: "max_failure_reasons",
    call: "POST /api/job-sheet/failure-reasons",
    send: settingsApi.setFailureReasons,
  },
] as const;

/** The sheet's lists of reasons: partly done, not going ahead, not fitted, and failed. */
function ReasonLists({ current, onSaved }: { current: Sheet; onSaved: (sheet: Sheet) => void }) {
  const access = useAccess();
  return (
    <>
      {REASON_LISTS.map((each) => (
        <Reasons
          key={each.id}
          id={each.id}
          title={each.title}
          list={current[each.list]}
          most={current[each.most]}
          mayChange={access.mayCall(each.call)}
          send={each.send}
          onSaved={onSaved}
          longest={current.max_label}
        />
      ))}
    </>
  );
}

/** Which kind of visit the checklist is for. */
function KindChoice(props: {
  readonly kinds: readonly VisitType[];
  readonly kind: VisitType;
  readonly onKind: (kind: VisitType) => void;
  readonly waiting?: boolean;
}) {
  return (
    <Toolbar label={copy.title} waiting={props.waiting ?? false}>
      <Field label={copy.kind} labelHidden>
        {(control) => (
          <Select
            {...control}
            pill
            width="choice"
            value={props.kind}
            onChange={(event) => {
              const chosen = props.kinds.find((each) => each === event.target.value);
              if (chosen !== undefined) props.onKind(chosen);
            }}
          >
            {props.kinds.map((each) => (
              <option key={each} value={each}>
                {typeName(each)}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </Toolbar>
  );
}

export function JobSheet() {
  const [loaded, retry, setSheet] = useLoad(settingsApi.jobSheet);
  const [kind, setKind] = useState<VisitType>("service");
  const access = useAccess();
  const mayChangeChecklists = access.mayCall("POST /api/job-sheet/checklists/{visit_type}");

  if (loaded.state !== "loaded") {
    return (
      <Stack>
        <KindChoice kinds={[kind]} kind={kind} onKind={setKind} waiting />
        <Panel titleId="checklist" title={copy.checklist(typeName(kind))}>
          <PanelWaits loaded={loaded} onRetry={retry} />
        </Panel>
      </Stack>
    );
  }
  const current = loaded.value;
  const checklist = current.checklists.find((each) => each.visit_type === kind);

  return (
    <Stack>
      <KindChoice kinds={current.checklists.map((each) => each.visit_type)} kind={kind} onKind={setKind} />
      {checklist !== undefined && !mayChangeChecklists && (
        <ListRead title={copy.checklist(typeName(kind))} list={checklist} />
      )}
      {checklist !== undefined && mayChangeChecklists && (
        <ListEditor
          key={kind}
          id={`checklist-${kind}`}
          title={copy.checklist(typeName(kind))}
          list={checklist}
          most={current.max_checklist_items}
          longest={current.max_label}
          itemLabel={copy.item}
          clientLabel={copy.clientWords}
          addLabel={copy.add}
          send={(items) => settingsApi.setChecklist(kind, items)}
          onSaved={setSheet}
        />
      )}
      <ReasonLists current={current} onSaved={setSheet} />
    </Stack>
  );
}
