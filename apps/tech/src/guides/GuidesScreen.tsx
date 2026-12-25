// Guides, from Me (docs/prompts/tech-redesign.md, "Guides"): a library of the four kinds of visit, each its steps in
// order and the tasks each guides, and every task read-only. Drawn from the visit engine and the checklists as ops set
// them, which the phone keeps (./checklists.ts), so it opens with no signal.

import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { cardStepsFor } from "@rules/policy/in-job-steps.ts";
import { VISIT_TYPES, type VisitType } from "@rules/config/visit-types.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { guides as copy, types } from "../content.ts";
import { TaskGuide } from "../steps/index.ts";
import { screensOf, taskFor, type Screen } from "../visit/index.ts";
import { useChecklists } from "./checklists.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./guides.module.css";
import { Chevron } from "../frame/Chevron.tsx";

/** A kind of visit's screens, in the order they are worked, as a visit of that kind would have them. */
export const screensFor = (type: VisitType): Screen[] =>
  screensOf({ type, one_visit: false, steps: cardStepsFor(type) });

/**
 * What a step is, in a line: "Same 5 shots"; a consultation's outcome, whether the client goes ahead. None where the
 * step's name says it.
 */
export const stepLine = (id: Screen["id"], consultation: boolean): string | undefined =>
  consultation && id === "outcome"
    ? copy.consultationOutcome
    : (copy.what as Partial<Record<Screen["id"], string>>)[id];

export function GuidesScreen() {
  return (
    <CardFrame title={copy.title} back="/me" foot={null}>
      <ListRows className={styles.rows} label={copy.title}>
        {VISIT_TYPES.map((type) => (
          <ListRow
            key={type}
            title={types[type]}
            meta={copy.steps(screensFor(type).length)}
            to={`/guides/${type}`}
            end={<Chevron />}
          />
        ))}
      </ListRows>
    </CardFrame>
  );
}

function StepWhat({ line }: { readonly line: string | undefined }) {
  return line === undefined ? null : <p className={typeLook("secondary", styles.stepWhat)}>{line}</p>;
}

/** One kind of visit's guide: each step numbered, with what it is, and the tasks a step of tasks guides. */
export function GuideScreen({ type, back }: { readonly type: VisitType; readonly back: string }) {
  const screens = screensFor(type);
  const tasks = useChecklists().lists[type];
  return (
    <CardFrame title={types[type]} sub={copy.steps(screens.length)} back={back} foot={null}>
      <ol className={styles.steps}>
        {screens.map((screen) => (
          <li key={screen.id} className={styles.step}>
            <p className={typeLook("body", classes(strong, styles.stepName))}>{screen.title}</p>
            {screen.id === "tasks" && (
              <ListRows className={styles.tasks} label={screen.title}>
                {tasks.map((item) => (
                  <ListRow
                    key={item.id}
                    title={taskFor(item).title}
                    to={`/guides/${type}/${item.id}`}
                    end={<Chevron />}
                  />
                ))}
              </ListRows>
            )}
            <StepWhat line={stepLine(screen.id, type === "consultation")} />
          </li>
        ))}
      </ol>
    </CardFrame>
  );
}

/** One task, read-only: the numbered instructions and what to watch for. */
export function GuideTaskScreen({ type, task }: { readonly type: VisitType; readonly task: string }) {
  const { lists, ready } = useChecklists();
  const item = lists[type].find((each) => each.id === task);
  const screen = screensFor(type).find((each) => each.id === "tasks");
  const back = `/guides/${type}`;
  if (item === undefined) {
    if (!ready)
      return (
        <CardFrame title={types[type]} sub={copy.title} back={back} foot={null}>
          {null}
        </CardFrame>
      );
    return (
      <CardFrame title={types[type]} sub={copy.title} back={back} foot={null}>
        <p className={styles.page}>{copy.gone}</p>
      </CardFrame>
    );
  }
  const words = taskFor(item);
  return (
    <CardFrame title={words.title} sub={copy.where(types[type], screen?.title ?? "")} back={back} foot={null}>
      <div className={styles.page}>
        <TaskGuide words={words} />
      </div>
    </CardFrame>
  );
}
