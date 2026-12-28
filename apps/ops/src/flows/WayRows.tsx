// The drawers of a path and of a fall-off (./StepDrawer.tsx), each row changed where it reads by whoever may.

import { ReadRow } from "@maneman/ui/RecordRows";
import { ValueRow } from "@maneman/ui/ValueRow";
import { TextButton } from "@maneman/ui/TextLink";
import form from "@maneman/ui/forms.module.css";
import { LONGEST_NAME } from "@rules/policy/flow-edits.ts";
import type { Fall, FlowDefinition } from "@rules/policy/flows.ts";
import { changesOf } from "@rules/policy/flow-answers.ts";
import type { ReactNode } from "react";
import { drawers as copy } from "../content/flow-drawers.ts";
import { CHANGES } from "../content/flows.ts";
import { useIsPhone } from "../lib/media.ts";
import { comingTo, fallLine, fallTo, goalWords, goals, laterThan, thenWords, watchedWords } from "./drawer-words.ts";
import { PickRow, type Pick } from "./EditRows.tsx";
import { asideNamed, BACK, fallChanged, freshId, ON, OWN, pathThen } from "./flow-edit.ts";
import { isLost, pathOf, placeOf, stepsIn, type Drop, type Path } from "./flow-tree.ts";
import type { FlowPage } from "./flow-view.ts";
import { comesByFall, fallMoved, watchable } from "./flow-ways.ts";
import { upper } from "./step-words.ts";
import styles from "./step-drawer.module.css";

/** A fall-off by its name, which opens it, and one line under it. */
export function FallLink({ page, drop: { fall }, children }: { page: FlowPage; drop: Drop; children: ReactNode }) {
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

/** Where a path leads once its steps are done: on, or to a later step. */
function ThenRow({ page, path }: { page: FlowPage; path: Path }) {
  const { flow } = page;
  const [step = ""] = path.id.split(":");
  const from = step === "aside" ? path.to : step;
  const last = path.steps.at(-1);
  return (
    <PickRow
      page={page}
      label={copy.then}
      value={last === undefined || last.kind === "step" ? ON : last.id}
      shown={thenWords(flow, path)}
      picks={[
        [ON, upper(copy.goesOn), pathThen(flow, path, ON)],
        ...laterThan(flow, from, last?.id).map(([id, words]): Pick => [id, words, pathThen(flow, path, id)]),
      ]}
    />
  );
}

function NameRow({ page: { editing, flow }, path }: { page: FlowPage; path: Path }) {
  const named = (name: string): FlowDefinition => asideNamed(flow.definition, path.id, name);
  // Asked of a name that is not its own, and no longer than one may be.
  if (editing?.allows(named(path.label === copy.name ? copy.then : copy.name)) !== true)
    return <ReadRow label={copy.name} value={path.label} />;
  return (
    <ValueRow
      kind="words"
      undo={false}
      label={copy.name}
      mayChange
      value={path.label}
      maxLength={LONGEST_NAME}
      save={async (typed) => {
        const name = typed.trim();
        if (name === "") return copy.nameMissing;
        const now = named(name);
        return editing.allows(now) ? editing.keep(now) : null;
      }}
    />
  );
}

export function PathRows({ page, path }: { page: FlowPage; path: Path }) {
  const { flow, tree } = page;
  const steps = stepsIn(path.steps).length;
  return (
    <div className={form.record}>
      {path.id.startsWith("aside:") ? (
        <>
          <NameRow page={page} path={path} />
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
      <ThenRow page={page} path={path} />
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
function FallToWords({ page, drop }: { page: FlowPage; drop: Drop }) {
  const isPhone = useIsPhone();
  const to = placeOf(page.flow, drop);
  const words = fallTo(page.flow, drop);
  if (isLost(page.flow, drop)) return <span className={styles.lost}>{words}</span>;
  if (!isPhone || to === null) return words;
  return (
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
  );
}

const leadsTo = (fall: Fall): string => ("back" in fall ? BACK : fall.next);

export function FallRows({ page, drop, path }: { page: FlowPage; drop: Drop; path: Path | null }) {
  const { editing, flow, tree } = page;
  const { definition } = flow;
  const { fall } = drop;
  const at = path?.id ?? "flow";
  const end = freshId("end", editing?.versions ?? [definition]);
  const changed = (happens: Fall["happens"], to: string) => fallChanged(definition, fall.id, { at, happens, to }, end);
  const places: Pick[] = watchable(definition).map((each) => [
    each,
    watchedWords(flow, pathOf(tree, each) ?? null),
    fallMoved(definition, fall.id, each),
  ]);
  const goes: Pick[] = [
    ...(comesByFall(definition, at) ? [[BACK, copy.whereTheyWere, changed(fall.happens, BACK)] as const] : []),
    [OWN, copy.ownSteps, changed(fall.happens, OWN)],
    ...goals(definition.steps, drop.steps === null ? leadsTo(fall) : undefined).map(({ id }): Pick => [
      id,
      goalWords(flow, id),
      changed(fall.happens, id),
    ]),
  ];
  return (
    <div className={form.record}>
      <PickRow page={page} label={copy.whileOn} value={at} shown={watchedWords(flow, path)} picks={places} />
      <PickRow
        page={page}
        label={copy.if}
        value={fall.happens}
        shown={CHANGES[fall.happens]}
        picks={changesOf(flow.id, flow.made).map((each) => [each, CHANGES[each], changed(each, leadsTo(fall))])}
      />
      <PickRow
        page={page}
        label={copy.theyGoTo}
        value={drop.steps === null ? leadsTo(fall) : OWN}
        shown={fallTo(flow, drop)}
        read={<FallToWords page={page} drop={drop} />}
        picks={goes}
      />
    </div>
  );
}
