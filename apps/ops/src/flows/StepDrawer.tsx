// What was pressed on a flow's page, in the drawer at its right: the start, a step, a path or a fall-off, each a row a
// line as it stands. Nothing is changed from here.

import { classes } from "@maneman/ui/classes";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { ReadRow } from "@maneman/ui/RecordRows";
import { TextButton } from "@maneman/ui/TextLink";
import form from "@maneman/ui/forms.module.css";
import type { FlowStep } from "@rules/policy/flows.ts";
import type { ReactNode } from "react";
import { drawers as copy } from "../content/flow-drawers.ts";
import { CHANGES, EVENTS } from "../content/flows.ts";
import {
  afterWhat,
  comingTo,
  endsIf,
  fallLine,
  fallTo,
  ifPast,
  lockNote,
  pathLine,
  thenWords,
  watchedWords,
} from "./drawer-words.ts";
import { dropOf, pathOf, placeOf, pathsOfStep, stepsIn, type Drop, type Path } from "./flow-tree.ts";
import type { Chosen, FlowPage, FlowView } from "./flow-view.ts";
import { useIsPhone } from "../lib/media.ts";
import { CallRows, MessageRows } from "./SaidRows.tsx";
import { askWords, isByStart, nameWords, oftenWords, upper, waitWords, whenWords, whoWords } from "./step-words.ts";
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

function WaitRows({ flow, step }: { flow: FlowView; step: Of<"wait"> }) {
  const past = ifPast(flow, step);
  return (
    <div className={form.record}>
      <ReadRow label={copy.waitsFor} value={waitWords(flow, step)} />
      {past !== null && <ReadRow label={copy.ifPast} value={past} />}
      <ReadRow label={copy.comesAfter} value={afterWhat(flow, step.id)} />
      {flow.in_it !== null && <ReadRow label={copy.waitingNow} value={copy.clients(flow.waiting[step.id] ?? 0)} />}
    </div>
  );
}

/** A branch's conditions in the order they are asked, each with where it leads, then everyone left. */
function BranchRows({ page: { flow, tree }, step }: { page: FlowPage; step: Of<"branch"> }) {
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
        <ReadRow label={copy.comesAfter} value={afterWhat(flow, step.id)} />
      </div>
    </>
  );
}

/** A fall-off by its name, which opens it, and one line under it. */
function FallLink({ page, drop: { fall }, children }: { page: FlowPage; drop: Drop; children: ReactNode }) {
  return (
    <>
      <TextButton
        compact
        className={styles.link}
        onClick={() => {
          page.choose({ kind: "fall", id: fall.id });
        }}
      >
        {CHANGES[fall.happens]}
      </TextButton>
      <span className={styles.sub}>{children}</span>
    </>
  );
}

function PathRows({ page, path }: { page: FlowPage; path: Path }) {
  const { flow, tree } = page;
  const steps = stepsIn(path.steps).length;
  return (
    <div className={form.record}>
      {path.id.startsWith("aside:") ? (
        <>
          <ReadRow label={copy.name} value={path.label} />
          {comingTo(tree, path).map((drop) => (
            <ReadRow
              key={drop.fall.id}
              label={copy.comeFrom}
              value={
                <FallLink page={page} drop={drop}>
                  {copy.atAnyStep}
                </FallLink>
              }
            />
          ))}
        </>
      ) : (
        <ReadRow label={copy.if} value={path.label} />
      )}
      <ReadRow label={copy.steps} value={steps === 0 ? copy.none : copy.stepCount(steps)} />
      <ReadRow label={copy.then} value={thenWords(flow, path)} />
      {path.falls.length === 0 && <ReadRow label={copy.fallOffs} value={copy.none} />}
      {path.falls.map((drop, at) => (
        <ReadRow
          key={drop.fall.id}
          label={at === 0 ? copy.fallOffs : ""}
          value={
            <FallLink page={page} drop={drop}>
              {fallLine(flow, drop)}
            </FallLink>
          }
        />
      ))}
    </div>
  );
}

/** On a phone, whose row for a fall-off only opens this, where they go is gone to from here. */
function FallRows({ page, drop, path }: { page: FlowPage; drop: Drop; path: Path | null }) {
  const { flow } = page;
  const isPhone = useIsPhone();
  const to = placeOf(flow, drop);
  const words = fallTo(flow, drop);
  return (
    <div className={form.record}>
      <ReadRow label={copy.whileOn} value={watchedWords(flow, path)} />
      <ReadRow label={copy.if} value={CHANGES[drop.fall.happens]} />
      <ReadRow
        label={copy.theyGoTo}
        value={
          isPhone && to !== null ? (
            <TextButton
              compact
              className={styles.link}
              onClick={() => {
                page.choose(null);
                page.go(to);
              }}
            >
              {words}
            </TextButton>
          ) : (
            words
          )
        }
      />
    </div>
  );
}

function StepRows({ page, step }: { page: FlowPage; step: Exclude<FlowStep, { kind: "end" }> }) {
  if (step.kind === "message") return <MessageRows flow={page.flow} step={step} />;
  if (step.kind === "call") return <CallRows flow={page.flow} step={step} />;
  return step.kind === "wait" ? <WaitRows flow={page.flow} step={step} /> : <BranchRows page={page} step={step} />;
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
  return (
    <FormDrawer
      title={title}
      sub={page.flow.name}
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
