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
import { kindOf } from "./call-kind.ts";
import { isLost, placeOf, splits, stepsIn, type Drop, type Path } from "./flow-tree.ts";
import { hoursOf, isChosen, lockOf, messageOf, wordsOf, type FlowPage } from "./flow-view.ts";
import { callHoursWords, lineWords, lower, placeWords, reachWords, timeWords } from "./step-words.ts";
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
  const { flow } = page;
  if (flow.locked || lockOf(flow, step) !== "all") return null;
  return (
    <span className={styles.lock} role="img" aria-label={copy.locked} title={copy.locked}>
      <Icon d={ACTION_ICONS.lock} size="xs" />
    </span>
  );
}

export function ChangedDot() {
  return <span className={styles.changed} role="img" aria-label={copy.changed} title={copy.changed} />;
}

/** The dot of what the draft changes: a step by its id, a path as `path:<id>`, a fall-off as `fall:<id>`. */
export function Changed({ page, part }: { page: FlowPage; part: string }) {
  return page.flow.changed.has(part) ? <ChangedDot /> : null;
}

type Standing = NonNullable<FlowPage["flow"]["messages"][number]["new_words"]>;

/** What a message's or a call's card says of its new words. */
const NEW_WORDS = {
  draft: [copy.toApprove, "attention"],
  not_received: [copy.toApprove, "attention"],
  approved: [copy.withWhatsApp, "attention"],
  with_whatsapp: [copy.withWhatsApp, "attention"],
  refused: [copy.refused, "error"],
  unreadable: [copy.unread, "error"],
} as const satisfies Record<Standing, readonly [string, string]>;

/**
 * What is to see to in a message or a call that is on: a call's kind, its new words, or a message's own while WhatsApp
 * has yet to pass them.
 */
function wordsBadge(page: FlowPage, step: FlowStep) {
  if (step.kind === "call") {
    if (step.off === true) return null;
    const kind = kindOf(page.flow.call_kinds, step.call_kind);
    // Its words are approved for a kind, so that comes first.
    if (kind === undefined)
      return [page.flow.call_kinds.length === 0 ? copy.noKindApproved : copy.noKind, "attention"] as const;
    if (page.flow.calls_to_approve.includes(step.id)) return NEW_WORDS.draft;
    return kind.waits ? ([copy.gettingReady, "attention"] as const) : null;
  }
  if (step.kind !== "message" || step.off === true) return null;
  const message = messageOf(page.flow, step);
  if ((message?.new_words ?? null) !== null) return NEW_WORDS[message?.new_words ?? "draft"];
  return message?.approved === false ? NEW_WORDS.with_whatsapp : null;
}
const isWithWhatsApp = (page: FlowPage, step: FlowStep): boolean => wordsBadge(page, step)?.[0] === copy.withWhatsApp;

/** What is to see to on a message, a call or a branch; nothing where all is well. */
export function StepBadge({ page, step }: { page: FlowPage; step: Reach | Extract<FlowStep, { kind: "branch" }> }) {
  if (step.kind === "branch") {
    const lost = page.flow.lost.filter((each) => each.step === step.id);
    if (lost.length === 0) return null;
    const isChoice = lost.every(({ choice }) => choice !== null);
    return <Badge tone="error">{isChoice ? copy.choiceGone : copy.answerGone}</Badge>;
  }
  if (step.off === true) return <Badge tone="neutral">{copy.off}</Badge>;
  const [words, tone] = wordsBadge(page, step) ?? [];
  return tone === undefined ? null : <Badge tone={tone}>{words}</Badge>;
}

/** The first of what a message or a call says, on one line; a call's past its hello. */
export function lineOf(page: FlowPage, step: Reach): string {
  if (step.kind === "message") return lineWords(wordsOf(messageOf(page.flow, step)));
  const [hello = "", next = hello] = step.script.en.split("\n");
  return next;
}

/** The name of a call's kind, on a line over what it says. */
export function KindLine({ page, step, className }: { page: FlowPage; step: Reach; className: string | undefined }) {
  const kind = step.kind === "call" ? kindOf(page.flow.call_kinds, step.call_kind) : undefined;
  return kind === undefined ? null : <span className={className}>{kind.name}</span>;
}

/** When a step goes, and who is at it now. */
export function Held({ page, step, className }: { page: FlowPage; step: Reach; className: string | undefined }) {
  const forYes = page.flow.awaiting_yes[step.id] ?? 0;
  const here = (page.flow.waiting[step.id] ?? 0) - forYes;
  const time =
    step.kind === "message" ? timeWords(page.flow, step) : copy.tries(step.tries, callHoursWords(page.flow, step));
  const hours = step.kind === "message" ? hoursOf(page.flow, step) : null;
  const until = hours?.until ?? null;
  const waiting = until === null ? flows.waiting(here) : flows.waitingFor(here, until);
  if (time === null && hours === null && here === 0 && forYes === 0) return null;
  return (
    <span className={className}>
      {time !== null && <span>{time}</span>}
      {hours !== null && <span>{copy.fromTo(hours.from, hours.to)}</span>}
      {here > 0 && <span>{step.kind === "call" ? copy.beingCalled(here) : waiting}</span>}
      {forYes > 0 && <span>{copy.waitingForYes(forYes)}</span>}
    </span>
  );
}

/** Where a fall-off's people go, as it stands on its row. */
function FallPlace({ page, drop }: { page: FlowPage; drop: Drop }) {
  const { fall, steps } = drop;
  if (steps !== null) {
    const own = stepsIn(steps).length;
    const ends = own === 0 && "next" in fall ? placeWords(page.flow, fall.next) : null;
    return <span className={styles.fallTo}>{ends ?? copy.ofItsOwn(own)}</span>;
  }
  if (isLost(page.flow, drop)) return <span className={classes(styles.fallTo, styles.lost)}>{copy.leadsNowhere}</span>;
  const isBack = "back" in fall;
  return (
    <span className={classes(styles.fallTo, placeOf(page.flow, drop) !== null && styles.fallPlace)}>
      <Icon d={isBack ? ACTION_ICONS.undo2 : ACTION_ICONS.chevronRight} size="xs" />
      <span>{isBack ? copy.whereTheyWere : placeWords(page.flow, fall.next)}</span>
    </span>
  );
}

export const fallWords = ({ happens }: Fall): string => copy.if(lower(CHANGES[happens]));

/** A fall-off: what happens, which opens it, and where they go, which goes there. On a phone, `whole`, one button opens it. */
export function FallRow({ page, drop, whole = false }: { page: FlowPage; drop: Drop; whole?: boolean }) {
  const { id } = drop.fall;
  const to = placeOf(page.flow, drop);
  const look = classes(styles.fall, isChosen(page, "fall", id) && styles.fallChosen);
  const open = () => {
    page.choose({ kind: "fall", id });
  };
  if (whole) {
    return (
      <Pressable className={classes(look, styles.fallWhole)} onClick={open}>
        <Icon d={ACTION_ICONS.logOut} size="xs" />
        <span>
          <span className={styles.fallIf}>{fallWords(drop.fall)}</span>
          <FallPlace page={page} drop={drop} />
        </span>
        <Changed page={page} part={`fall:${id}`} />
      </Pressable>
    );
  }
  return (
    <div className={look}>
      <Icon d={ACTION_ICONS.logOut} size="xs" />
      <span>
        <Pressable onClick={open}>{fallWords(drop.fall)}</Pressable>
        {to === null ? (
          <FallPlace page={page} drop={drop} />
        ) : (
          <Pressable
            className={styles.fallLink}
            onClick={() => {
              page.go(to);
            }}
          >
            <FallPlace page={page} drop={drop} />
          </Pressable>
        )}
      </span>
      <Changed page={page} part={`fall:${id}`} />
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
        <Changed page={page} part={`path:${path.id}`} />
        {splits(path) && (
          <IconButton
            d={isShut ? ACTION_ICONS.chevronDown : ACTION_ICONS.chevronUp}
            label={(isShut ? copy.open : copy.fold)(path.label)}
            size="small"
            data-fold=""
            onClick={() => {
              page.fold(path.id);
            }}
          />
        )}
      </div>
      {path.falls.map((drop) => (
        <FallRow key={drop.fall.id} page={page} drop={drop} whole={bar} />
      ))}
    </div>
  );
}

/** A folded path: how many steps it holds and how many reach the client, with who and what waits in it. */
export function Folded({ page, path }: { page: FlowPage; path: Path }) {
  const steps = stepsIn(path.steps);
  const here = steps.reduce((sum, { id }) => sum + (page.flow.waiting[id] ?? 0), 0);
  const withWhatsApp = steps.filter((step) => isWithWhatsApp(page, step)).length;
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
        {withWhatsApp > 0 && ` · ${flows.withWhatsApp(withWhatsApp)}`}
      </span>
    </Pressable>
  );
}
