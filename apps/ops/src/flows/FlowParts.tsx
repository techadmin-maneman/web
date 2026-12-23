// The parts of a flow the canvas and a phone's list share: a path's head with its fall-offs, a folded path, and what
// stands on a step besides its words.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import { Icon } from "@maneman/ui/Icon";
import { IconButton } from "@maneman/ui/IconButton";
import { Pressable } from "@maneman/ui/Pressable";
import type { Fall, FlowStep } from "@rules/policy/flows.ts";
import { CHANGES, flowPage as copy, flows } from "../content/flows.ts";
import { splits, stepsIn, type Drop, type Path } from "./flow-tree.ts";
import { isChosen, lockOf, messageOf, wordsOf, type FlowPage } from "./flow-view.ts";
import { hourWords, lineWords, lower, placeWords, reachWords, timeWords } from "./step-words.ts";
import styles from "./flow-parts.module.css";

type Reach = Extract<FlowStep, { kind: "message" | "call" }>;

export const STEP_ICONS = {
  message: ACTION_ICONS.send,
  call: ACTION_ICONS.phoneOutgoing,
  wait: ACTION_ICONS.alarmClock,
  branch: ACTION_ICONS.merge,
  end: ACTION_ICONS.check,
  jump: ACTION_ICONS.chevronRight,
} as const;

/** The lock of a step no one may change, where the flow is not locked whole: its head says that. */
export function Lock({ page, step }: { page: FlowPage; step: string }) {
  if (page.flow.locked || lockOf(page.flow, step) !== "all") return null;
  return (
    <span className={styles.lock} role="img" aria-label={copy.locked} title={copy.locked}>
      <Icon d={ACTION_ICONS.lock} size="xs" />
    </span>
  );
}

/** What is to see to on a message or a call; nothing where all is well. */
export function StepBadge({ page, step }: { page: FlowPage; step: Reach }) {
  if (step.off === true) return <Badge tone="neutral">{copy.off}</Badge>;
  if (step.kind === "call" || messageOf(page.flow, step)?.approved !== false) return null;
  return <Badge tone="attention">{copy.withWhatsApp}</Badge>;
}

/** The first of what a message or a call says, on one line; a call's past its hello. */
export function lineOf(page: FlowPage, step: Reach): string {
  if (step.kind === "message") return lineWords(wordsOf(messageOf(page.flow, step)));
  const [hello = "", next = hello] = step.script.en.split("\n");
  return next;
}

/** When a step goes, and who is at it now. */
export function Held({ page, step, className }: { page: FlowPage; step: Reach; className: string | undefined }) {
  const here = page.flow.waiting[step.id] ?? 0;
  const time =
    step.kind === "message"
      ? timeWords(page.flow, step)
      : copy.tries(step.tries, hourWords(step.hours.from), hourWords(step.hours.to));
  if (time === null && here === 0) return null;
  return (
    <span className={className}>
      {time !== null && <span>{time}</span>}
      {here > 0 && <span>{step.kind === "call" ? copy.beingCalled(here) : flows.waiting(here)}</span>}
    </span>
  );
}

function FallPlace({ page, drop: { fall, steps } }: { page: FlowPage; drop: Drop }) {
  if (steps !== null) return <span className={styles.fallTo}>{copy.ofItsOwn(stepsIn(steps).length)}</span>;
  if ("back" in fall) {
    return (
      <span className={styles.fallTo}>
        <Icon d={ACTION_ICONS.undo2} size="xs" />
        <span>{copy.whereTheyWere}</span>
      </span>
    );
  }
  // Many paths end, so an end is no one place to go to.
  if (page.flow.definition.steps.some(({ id, kind }) => id === fall.next && kind === "end")) {
    return (
      <span className={styles.fallTo}>
        <Icon d={ACTION_ICONS.chevronRight} size="xs" />
        <span>{placeWords(page.flow, fall.next)}</span>
      </span>
    );
  }
  return (
    <Pressable
      className={classes(styles.fallTo, styles.fallLink)}
      onClick={() => {
        page.go(fall.next);
      }}
    >
      <Icon d={ACTION_ICONS.chevronRight} size="xs" />
      <span>{placeWords(page.flow, fall.next)}</span>
    </Pressable>
  );
}

export const fallWords = ({ happens }: Fall): string => copy.if(lower(CHANGES[happens]));

/** A fall-off: what happens, which opens it, and where they go, which goes there. */
export function FallRow({ page, drop }: { page: FlowPage; drop: Drop }) {
  const { id } = drop.fall;
  return (
    <div className={classes(styles.fall, isChosen(page, "fall", id) && styles.fallChosen)}>
      <Icon d={ACTION_ICONS.logOut} size="xs" />
      <span>
        <Pressable
          onClick={() => {
            page.choose({ kind: "fall", id });
          }}
        >
          {fallWords(drop.fall)}
        </Pressable>
        <FallPlace page={page} drop={drop} />
      </span>
    </div>
  );
}

/** A path's name, which opens it, and its fall-offs; `bar`, across a phone. */
export function PathHead({ page, path, bar = false }: { page: FlowPage; path: Path; bar?: boolean }) {
  const isShut = page.folded.has(path.id);
  return (
    <div
      className={classes(bar ? styles.headBar : styles.head, isChosen(page, "path", path.id) && styles.chosen)}
      data-step={`path:${path.id}`}
    >
      <div className={styles.headTop}>
        <Pressable
          className={styles.headIf}
          onClick={() => {
            page.choose({ kind: "path", id: path.id });
          }}
        >
          {path.label}
        </Pressable>
        {splits(path) && (
          <IconButton
            d={isShut ? ACTION_ICONS.chevronDown : ACTION_ICONS.chevronUp}
            label={(isShut ? copy.open : copy.fold)(path.label)}
            size="sm"
            data-fold=""
            onClick={() => {
              page.fold(path.id);
            }}
          />
        )}
      </div>
      {path.falls.map((drop) => (
        <FallRow key={drop.fall.id} page={page} drop={drop} />
      ))}
    </div>
  );
}

/** A folded path: how many steps it holds, and how many of them reach the client. */
export function Folded({ page, path }: { page: FlowPage; path: Path }) {
  const steps = stepsIn(path.steps);
  const here = steps.reduce((sum, { id }) => sum + (page.flow.waiting[id] ?? 0), 0);
  return (
    <Pressable
      className={styles.folded}
      data-step={`folded:${path.id}`}
      onClick={() => {
        page.fold(path.id);
      }}
    >
      <span className={styles.title}>{copy.stepCount(steps.length)}</span>
      <span className={styles.sub}>
        {reachWords(steps)}
        {here > 0 && ` · ${flows.waiting(here)}`}
      </span>
    </Pressable>
  );
}
