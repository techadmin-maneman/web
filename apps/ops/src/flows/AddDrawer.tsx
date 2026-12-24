// What is added to a flow, in the drawer at its page's right: a message (./AddMessage.tsx), a call (./AddCall.tsx), a wait,
// a branch (./AddBranch.tsx) or a fall-off, each kept in the flow's draft as it is added. An end asks for nothing but a
// yes, once its place is known.

import { AddForm } from "@maneman/ui/AddForm";
import { classes } from "@maneman/ui/classes";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { drawers as copy, editing as words } from "../content/flow-drawers.ts";
import { CHANGES } from "../content/flows.ts";
import { AddBranch } from "./AddBranch.tsx";
import { AddCall } from "./AddCall.tsx";
import { AddMessage } from "./AddMessage.tsx";
import {
  changesAt,
  countsOpen,
  endingAt,
  goesAt,
  partsOpen,
  pastsAt,
  placesFor,
  sendAdded,
  watchedAt,
  type Adding,
  type AddTo,
} from "./adding.ts";
import { goalWords, stepsGone, watchedWords } from "./drawer-words.ts";
import { BACK, fallAdded, freshId, OWN, waitAdded, type IfPast } from "./flow-edit.ts";
import { pathOf } from "./flow-tree.ts";
import type { FlowPage } from "./flow-view.ts";
import { KeySelect } from "./KeySelect.tsx";
import { countedWords } from "./step-words.ts";
import { useUnsaved } from "./Unsaved.tsx";
import { LengthBoxes } from "./WaitRows.tsx";
import { focusHead } from "./focus-head.ts";
import { manyIn, MOST, unitsWith, type LengthDraft } from "./wait-length.ts";

interface FormProps {
  readonly to: AddTo;
  readonly place: string;
  readonly onDone: () => void;
}

const PASTS = { on: copy.goesStraightOn, skip: copy.skips, end: copy.leaves } as const satisfies Record<IfPast, string>;

function AddWait({ to, place: first, onDone }: FormProps) {
  const { flow, editing } = to;
  const [place, setPlace] = useState(first);
  const [length, setLength] = useState<LengthDraft>({ many: "", unit: "days", from: "0" });
  const [past, setPast] = useState<IfPast>("on");
  const places = useMemo(() => placesFor(to, "wait"), [to]);
  const counts = useMemo(() => countsOpen(to, place), [to, place]);
  const pasts = pastsAt(flow, place);
  const many = manyIn(length.many, 0);
  const counted = counts[Number(length.from)];
  const added = () =>
    counted === undefined || many === null
      ? null
      : waitAdded(flow, place, { id: freshId("wait", editing.versions), counted, past, unit: length.unit, many });
  return (
    <AddForm
      title={words.add.wait}
      titledByPanel
      words={{ add: words.add.wait }}
      errors={{ ...editing.errors, held: words.add.held, many: words.length(0, MOST) }}
      boxes={["many"]}
      missing={many === null ? "many" : null}
      send={() => sendAdded(editing, added(), "held")}
      onAdded={onDone}
      onCancel={onDone}
    >
      <div className={form.fields}>
        <Field label={copy.comesAfter} className={form.field}>
          {(control) => (
            <KeySelect
              control={control}
              value={place}
              choices={places}
              onChange={(next) => {
                setPlace(next);
                setLength({ ...length, from: "0" });
                if (!pastsAt(flow, next).includes(past)) setPast("on");
              }}
            />
          )}
        </Field>
        <Field label={copy.waitsFor} className={form.field} box="many">
          {(control) => (
            <LengthBoxes
              control={control}
              draft={length}
              type={setLength}
              units={unitsWith("days")}
              from={counts.map((each) => countedWords(flow, "", each))}
            />
          )}
        </Field>
        <Field label={copy.ifPast} className={form.field}>
          {(control) => (
            <KeySelect
              control={control}
              value={past}
              choices={pasts.map((each) => [each, PASTS[each]] as const)}
              onChange={(next) => {
                setPast(pasts.find((each) => each === next) ?? "on");
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}

function AddFall({ to, place, onDone }: FormProps) {
  const { flow, tree, editing } = to;
  const { definition } = flow;
  const [typed, type] = useState({ at: watchedAt(to, place), is: "", to: "" });
  const parts = useMemo(() => partsOpen(to), [to]);
  const changes = changesAt(flow, typed.at);
  const happens = changes.find((each) => each === typed.is);
  const ids = { fall: freshId("fall", editing.versions), end: freshId("end", editing.versions) };
  const [any] = changes;
  const goes = goesAt(flow, typed.at).filter(
    (each) => any !== undefined && editing.allows(fallAdded(definition, { at: typed.at, happens: any, to: each }, ids)),
  );
  const goesWords = (key: string): string => {
    if (key === BACK) return copy.whereTheyWere;
    return key === OWN ? copy.ownSteps : goalWords(flow, key);
  };
  const missing = typed.to === "" ? "to" : null;
  return (
    <AddForm
      title={words.add.fall}
      titledByPanel
      words={{ add: words.add.fall }}
      errors={{ ...editing.errors, is: words.add.is, to: words.add.to }}
      boxes={["is", "to"]}
      missing={happens === undefined ? "is" : missing}
      send={() =>
        sendAdded(
          editing,
          happens === undefined ? null : fallAdded(definition, { at: typed.at, happens, to: typed.to }, ids),
        )
      }
      onAdded={onDone}
      onCancel={onDone}
    >
      <div className={form.fields}>
        <Field label={copy.whileOn} className={classes(form.field, form.wide)}>
          {(control) => (
            <KeySelect
              control={control}
              value={typed.at}
              choices={parts.map((at) => [at, watchedWords(flow, pathOf(tree, at) ?? null)] as const)}
              onChange={(at) => {
                type({
                  at,
                  is: changesAt(flow, at).some((each) => each === typed.is) ? typed.is : "",
                  to: goesAt(flow, at).includes(typed.to) ? typed.to : "",
                });
              }}
            />
          )}
        </Field>
        <Field label={copy.if} className={classes(form.field, form.wide)} box="is">
          {(control) => (
            <KeySelect
              control={control}
              value={typed.is}
              choices={changes.map((each) => [each, CHANGES[each]] as const)}
              onChange={(is) => {
                type({ ...typed, is });
              }}
            />
          )}
        </Field>
        <Field label={copy.theyGoTo} className={classes(form.field, form.wide)} box="to">
          {(control) => (
            <KeySelect
              control={control}
              value={typed.to}
              choices={goes.map((each) => [each, goesWords(each)] as const)}
              onChange={(next) => {
                type({ ...typed, to: next });
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}

/** Where the flow is to end, where the button pressed was none of its places. The yes is asked after. */
function EndWhere({ to, place: first, onDone, onChosen }: FormProps & { onChosen: (place: string) => void }) {
  const [place, setPlace] = useState(first);
  const places = useMemo(() => placesFor(to, "end"), [to]);
  return (
    <AddForm
      title={words.add.end}
      titledByPanel
      words={{ add: words.add.end }}
      errors={to.editing.errors}
      boxes={[]}
      missing={null}
      send={() => Promise.resolve({ ok: true, body: null })}
      onAdded={() => {
        onChosen(place);
      }}
      onCancel={onDone}
    >
      <div className={form.fields}>
        <Field label={copy.comesAfter} className={classes(form.field, form.wide)}>
          {(control) => <KeySelect control={control} value={place} choices={places} onChange={setPlace} />}
        </Field>
      </div>
    </AddForm>
  );
}

const FORMS = { message: AddMessage, call: AddCall, wait: AddWait, branch: AddBranch, fall: AddFall } as const;

/** The flow ended at a place, asked once. What was refused is said on the page. */
function EndHere(props: Omit<FormProps, "place"> & { adding: Adding; chosen: FlowPage["chosen"] }) {
  const { to, adding, chosen, onDone } = props;
  const { flow, editing } = to;
  const { place } = adding;
  const [asked, setAsked] = useState(true);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pressed, setPressed] = useState(adding);
  // Chosen again at the same place, after it was refused.
  if (pressed !== adding) {
    setPressed(adding);
    setAsked(true);
    setRefusal(null);
  }
  // Gone on to something else, what was refused is said no more.
  const [open, setOpen] = useState(chosen);
  if (open !== chosen) {
    setOpen(chosen);
    if (chosen !== null) setRefusal(null);
  }
  // On a phone it is drawn above the list, and the button that adds is under it.
  const said = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (refusal !== null) said.current?.scrollIntoView({ block: "center" });
  }, [refusal]);
  const [, once] = useOneAtATime();
  const now = endingAt(to, place);
  if (refusal !== null) {
    return (
      <div ref={said} data-refusal="">
        <Notice tone="bad">
          <span role="alert">{refusal}</span>
        </Notice>
      </div>
    );
  }
  if (!asked || now === null) return null;
  const gone = stepsGone(flow.definition, now);
  const end = () =>
    once(async () => {
      setAsked(false);
      const why = await editing.keep(now);
      setRefusal(why);
      if (why !== null) return;
      onDone();
      focusHead();
    });
  return (
    <ConfirmSheet
      title={words.end.asks}
      body={words.end.steps(gone)}
      yes={words.end.yes}
      no={words.end.keep(gone)}
      onYes={() => {
        void end();
      }}
      onNo={onDone}
    />
  );
}

export function AddDrawer({ page, adding }: { page: FlowPage; adding: Adding }) {
  const { flow, tree, editing } = page;
  const to = useMemo(() => (editing === null ? null : { flow, tree, editing }), [flow, tree, editing]);
  const { leave, within, question } = useUnsaved();
  if (to === null) return null;
  const onDone = () => {
    page.add(null);
  };
  const { kind, place } = adding;
  if (kind === "end" && adding.isOpen !== true)
    return <EndHere to={to} adding={adding} chosen={page.chosen} onDone={onDone} />;
  const endAt = (at: string) => {
    page.add({ kind: "end", place: at });
  };
  const Form = kind === "end" ? null : FORMS[kind];
  const onCancel = () => {
    leave(onDone);
  };
  return (
    <FormDrawer title={words.add[kind]} sub={flow.name} onClose={onCancel}>
      {Form === null ? (
        <EndWhere to={to} place={place} onDone={onDone} onChosen={endAt} />
      ) : (
        within(<Form to={to} place={place} onDone={onDone} onCancel={onCancel} reread={page.reread} />)
      )}
      {question}
    </FormDrawer>
  );
}
