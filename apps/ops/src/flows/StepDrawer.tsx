// What was pressed on a flow's page, in the drawer at its right: the start, a step, a path or a fall-off, each a row a
// line, changed where it reads by whoever may.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { ReadRow } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import type { FlowStep } from "@rules/policy/flows.ts";
import type { ReactNode } from "react";
import { drawers as copy, editing as words } from "../content/flow-drawers.ts";
import { EVENTS } from "../content/flows.ts";
import { endsIf, lockNote, untrueNote } from "./drawer-words.ts";
import { partsOpen } from "./adding.ts";
import { dropOf, pathOf } from "./flow-tree.ts";
import { lockOf, messageOf, type Chosen, type FlowPage, type FlowView } from "./flow-view.ts";
import { BranchRows } from "./BranchRows.tsx";
import { lostNote } from "./call-kind.ts";
import { Remove, removing } from "./Remove.tsx";
import { CallDrawer } from "./CallDrawer.tsx";
import { MessageDrawer } from "./MessageDrawer.tsx";
import { CodeRows, MessageRows } from "./SaidRows.tsx";
import { StartRows } from "./StartRows.tsx";
import { askWords, nameWords, oftenWords, upper, whoWords } from "./step-words.ts";
import { WaitRows } from "./WaitRows.tsx";
import { FallRows, PathRows } from "./WayRows.tsx";
import styles from "./step-drawer.module.css";

/** The start of a flow a release brought, which nobody changes here; one ops made has rows of its own. */
function ReleaseStart({ flow }: { flow: FlowView }) {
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

function StepRows({ page, step }: { page: FlowPage; step: Exclude<FlowStep, { kind: "end" | "call" }> }) {
  if (step.kind === "message") return <CodeRows page={page} step={step} />;
  return step.kind === "wait" ? <WaitRows page={page} step={step} /> : <BranchRows page={page} step={step} />;
}

interface Opened {
  readonly title: string;
  /** Why it may not be changed. */
  readonly note?: string | null;
  /** What it holds back from going live, for whoever may put it right. */
  readonly warning?: string | null;
  readonly rows: ReactNode;
}

/** What was pressed, by its title and its rows; null for one the flow does not hold. */
function openedOf(page: FlowPage, chosen: Chosen): Opened | null {
  const { flow, tree } = page;
  if (chosen.kind === "start") {
    return { title: copy.titles.start, rows: flow.made ? <StartRows page={page} /> : <ReleaseStart flow={flow} /> };
  }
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
    warning: page.editing === null ? null : (untrueNote(flow, step.id) ?? lostNote(flow, step.id)),
    // A call's rows are its drawer's own (./CallDrawer.tsx).
    rows: step.kind === "call" ? null : <StepRows page={page} step={step} />,
  };
}

/** A path takes another fall-off, and may be taken out as anything else opened may. */
function footOf(page: FlowPage, chosen: Chosen): ReactNode {
  const { editing, flow } = page;
  const without = removing(page, chosen);
  const takesFall = chosen.kind === "path" && editing !== null && partsOpen({ flow, editing }).includes(chosen.id);
  if (!takesFall && without === null) return undefined;
  return (
    <>
      {takesFall && (
        <Button
          variant="secondary"
          size="small"
          icon={ACTION_ICONS.plus}
          onClick={() => {
            page.add({ kind: "fall", place: `path:${chosen.id}` });
          }}
        >
          {words.add.fall}
        </Button>
      )}
      {without !== null && <Remove page={page} removing={without} />}
    </>
  );
}

const stepAt = ({ flow }: FlowPage, chosen: Chosen): FlowStep | undefined =>
  chosen.kind === "step" ? flow.definition.steps.find(({ id }) => id === chosen.id) : undefined;

/** The message pressed, where its words are ours to read and change; a sign-in code's are WhatsApp's. */
function writtenIn({ flow }: FlowPage, step: FlowStep | undefined) {
  if (step?.kind !== "message") return null;
  const said = messageOf(flow, step);
  return said?.en ? { step, said } : null;
}

export function StepDrawer({ page, chosen }: { page: FlowPage; chosen: Chosen }) {
  const opened = openedOf(page, chosen);
  if (opened === null) return null;
  const { title, note = null, warning = null, rows } = opened;
  const above = (
    <>
      {note !== null && (
        <div className={styles.note}>
          <Notice tone="info">{note}</Notice>
        </div>
      )}
      {warning !== null && (
        <div className={styles.note}>
          <Notice tone="warning">{warning}</Notice>
        </div>
      )}
    </>
  );
  const step = stepAt(page, chosen);
  if (step?.kind === "call") {
    return <CallDrawer page={page} step={step} title={title} above={above} remove={footOf(page, chosen)} />;
  }
  const written = writtenIn(page, step);
  if (written !== null) {
    return (
      <MessageDrawer
        page={page}
        said={written.said}
        title={title}
        above={above}
        isLocked={lockOf(page.flow, written.step.id) === "all"}
        rows={(stands, kind) => <MessageRows page={page} step={written.step} stands={stands} kind={kind} />}
        remove={footOf(page, chosen)}
      />
    );
  }
  return (
    <FormDrawer
      title={title}
      sub={page.flow.name}
      foot={footOf(page, chosen)}
      onClose={() => {
        page.choose(null);
      }}
    >
      {above}
      {rows}
    </FormDrawer>
  );
}
