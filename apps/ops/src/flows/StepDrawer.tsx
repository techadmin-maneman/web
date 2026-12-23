// What was pressed on a flow's page, in the drawer at its right: the start, a step, a path or a fall-off, each a row a
// line, changed where it reads by whoever may.

import { classes } from "@maneman/ui/classes";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { ReadRow } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import type { FlowStep } from "@rules/policy/flows.ts";
import type { ReactNode } from "react";
import { drawers as copy } from "../content/flow-drawers.ts";
import { EVENTS } from "../content/flows.ts";
import { endsIf, lockNote, pathLine } from "./drawer-words.ts";
import { dropOf, pathOf, pathsOfStep } from "./flow-tree.ts";
import type { Chosen, FlowPage, FlowView } from "./flow-view.ts";
import { AfterRow } from "./EditRows.tsx";
import { Remove, removing } from "./Remove.tsx";
import { CallRows, MessageRows } from "./SaidRows.tsx";
import { askWords, isByStart, nameWords, oftenWords, upper, whenWords, whoWords } from "./step-words.ts";
import { WaitRows } from "./WaitRows.tsx";
import { FallRows, PathRows } from "./WayRows.tsx";
import styles from "./step-drawer.module.css";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;

function StartRows({ flow }: { flow: FlowView }) {
  return (
    <div className={form.record}>
      {flow.definition.starts.map((start) => (
        <ReadRow key={start.event} label={upper(EVENTS[start.event])} value={oftenWords(start)} />
      ))}
      <ReadRow label={copy.onlyFor} value={whoWords(flow)} />
      <ReadRow label={copy.endsIf} value={endsIf(flow)} />
      {flow.in_it !== null && <ReadRow label={copy.inItNow} value={copy.clients(flow.in_it)} />}
    </div>
  );
}

/** A branch's conditions in the order they are asked, each with where it leads, then everyone left. */
function BranchRows({ page, step }: { page: FlowPage; step: Of<"branch"> }) {
  const { flow, tree } = page;
  const byStart = isByStart(flow, step);
  const paths = pathsOfStep(tree, step.id);
  const lineOf = (key: string): string => {
    const path = paths.find(({ id }) => id === `${step.id}:${key}`);
    return path === undefined ? "" : pathLine(flow, path);
  };
  const rest = paths.find(({ id }) => id === `${step.id}:else`)?.label ?? "";
  const restLine = lineOf("else");
  return (
    <>
      <ol className={styles.items}>
        {step.paths.map(({ when }, at) => {
          const asked = at === 0 ? copy.if : copy.orIf;
          return (
            <li key={whenWords(flow, when)}>
              <ReadRow
                item
                label={byStart ? copy.when : asked}
                value={
                  <>
                    {whenWords(flow, when)}
                    <span className={styles.sub}>{lineOf(String(at))}</span>
                  </>
                }
              />
            </li>
          );
        })}
      </ol>
      <div className={classes(form.record, styles.after)}>
        {byStart ? (
          <ReadRow
            label={copy.when}
            value={
              <>
                {rest}
                <span className={styles.sub}>{restLine}</span>
              </>
            }
          />
        ) : (
          <ReadRow label={rest === copy.no ? copy.ifNot : rest} value={restLine} />
        )}
        <AfterRow page={page} id={step.id} />
      </div>
    </>
  );
}

function StepRows({ page, step }: { page: FlowPage; step: Exclude<FlowStep, { kind: "end" }> }) {
  if (step.kind === "message") return <MessageRows page={page} step={step} />;
  if (step.kind === "call") return <CallRows page={page} step={step} />;
  return step.kind === "wait" ? <WaitRows page={page} step={step} /> : <BranchRows page={page} step={step} />;
}

/** What was pressed, by its title and its rows; null for one the flow does not hold. */
function openedOf(page: FlowPage, chosen: Chosen): { title: string; note?: string | null; rows: ReactNode } | null {
  const { flow, tree } = page;
  if (chosen.kind === "start") return { title: copy.titles.start, rows: <StartRows flow={flow} /> };
  if (chosen.kind === "path") {
    const path = pathOf(tree, chosen.id);
    return path === undefined ? null : { title: copy.titles.path, rows: <PathRows page={page} path={path} /> };
  }
  if (chosen.kind === "fall") {
    const found = dropOf(tree, chosen.id);
    return found === null ? null : { title: copy.titles.fall, rows: <FallRows page={page} {...found} /> };
  }
  const step = flow.definition.steps.find(({ id }) => id === chosen.id);
  if (step === undefined || step.kind === "end") return null;
  const titles = { wait: copy.titles.wait, branch: askWords(flow, step.id) };
  return {
    title: step.kind === "wait" || step.kind === "branch" ? titles[step.kind] : nameWords(flow, step),
    note: lockNote(flow, step),
    rows: <StepRows page={page} step={step} />,
  };
}

export function StepDrawer({ page, chosen }: { page: FlowPage; chosen: Chosen }) {
  const opened = openedOf(page, chosen);
  if (opened === null) return null;
  const { title, note = null, rows } = opened;
  const without = removing(page, chosen);
  return (
    <FormDrawer
      title={title}
      sub={page.flow.name}
      foot={without === null ? undefined : <Remove page={page} removing={without} />}
      onClose={() => {
        page.choose(null);
      }}
    >
      {note !== null && (
        <div className={styles.note}>
          <Notice tone="info">{note}</Notice>
        </div>
      )}
      {rows}
    </FormDrawer>
  );
}
