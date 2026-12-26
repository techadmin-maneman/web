// The steps on the canvas (./FlowCanvas.tsx): a card for what reaches them or parts them, a pill for a wait or an end,
// joined by lines.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { classes } from "@maneman/ui/classes";
import { Icon } from "@maneman/ui/Icon";
import { Pressable } from "@maneman/ui/Pressable";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { Fragment, useLayoutEffect, useRef } from "react";
import { flowPage as copy, flows } from "../content/flows.ts";
import { AddHere } from "./AddMenu.tsx";
import {
  Changed,
  fallWords,
  Folded,
  Held,
  KindLine,
  lineOf,
  Lock,
  PathHead,
  STEP_ICONS,
  StepBadge,
} from "./FlowParts.tsx";
import { betweenWords } from "./drawer-words.ts";
import { otherWay, stopsHere, type Drop, type Path, type TreeNode, type WorkStep } from "./flow-tree.ts";
import { isChosen, isSwapped, type FlowPage } from "./flow-view.ts";
import { askWords, nameWords, placeWords, waitWords } from "./step-words.ts";
import styles from "./flow-canvas.module.css";

function WaitPill({ page, step, hasPaths }: CardProps<"wait"> & { hasPaths: boolean }) {
  const here = page.flow.waiting[step.id] ?? 0;
  return (
    <>
      <Icon d={STEP_ICONS.wait} size="xs" />
      <span>
        <span>{waitWords(page.flow, step)}</span>
        {here > 0 && <span className={styles.sub}>{flows.waiting(here)}</span>}
        {otherWay(step) !== null && !hasPaths && <span className={styles.sub}>{copy.pastEnds}</span>}
        {isSwapped(page.flow, step.id) && <VisuallyHidden>{copy.isSwapped}</VisuallyHidden>}
      </span>
      <Changed page={page} part={step.id} />
      <Lock page={page} step={step.id} />
    </>
  );
}
interface CardProps<Kind extends WorkStep["kind"]> {
  readonly page: FlowPage;
  readonly step: Extract<WorkStep, { kind: Kind }>;
}

function CardBody({ page, step }: CardProps<"message" | "call" | "branch">) {
  return (
    <>
      <span className={styles.top}>
        <Icon d={STEP_ICONS[step.kind]} size="xs" />
        {copy.kinds[step.kind]}
        <span className={styles.badges}>
          <Changed page={page} part={step.id} />
          <Lock page={page} step={step.id} />
          <StepBadge page={page} step={step} />
        </span>
      </span>
      {(step.kind !== "call" || step.name !== undefined) && (
        <span className={styles.title}>
          {step.kind === "branch" ? askWords(page.flow, step.id) : nameWords(page.flow, step)}
        </span>
      )}
      {step.kind !== "branch" && (
        <>
          <KindLine page={page} step={step} className={styles.line} />
          <span className={styles.line}>{lineOf(page, step)}</span>
          <Held page={page} step={step} className={styles.held} />
        </>
      )}
    </>
  );
}

function Card({ page, node }: { page: FlowPage; node: TreeNode }) {
  if (node.kind === "end") {
    return (
      <span className={classes(styles.pill, styles.end)} data-step={node.id}>
        <Icon d={STEP_ICONS.end} size="xs" />
        {node.words}
      </span>
    );
  }
  if (node.kind === "jump") {
    return (
      <Pressable
        className={classes(styles.pill, styles.jump)}
        data-jump=""
        onClick={() => {
          page.go(node.id);
        }}
      >
        <Icon d={STEP_ICONS.jump} size="xs" />
        <span>{copy.goesTo(placeWords(page.flow, node.id))}</span>
      </Pressable>
    );
  }
  const { step } = node;
  return (
    <Pressable
      className={classes(
        step.kind === "wait" ? styles.pill : styles.card,
        "off" in step && step.off === true && styles.off,
        isSwapped(page.flow, step.id) && styles.swapped,
        (isChosen(page, "step", step.id) || page.lit === step.id) && styles.chosen,
      )}
      data-step={step.id}
      onClick={() => {
        page.choose({ kind: "step", id: step.id });
      }}
    >
      {step.kind === "wait" ? (
        <WaitPill page={page} step={step} hasPaths={node.paths.length > 0} />
      ) : (
        <CardBody page={page} step={step} />
      )}
    </Pressable>
  );
}

/** A run of steps from the top down, each under its line, which takes more where the flow would. */
export function Column(props: {
  readonly page: FlowPage;
  readonly nodes: readonly TreeNode[];
  /** The place the first of them stands at (./flow-ways.ts). */
  readonly first: string;
}) {
  const { page, nodes, first } = props;
  return (
    <div className={styles.column}>
      {nodes.map((node, at) => {
        const between = betweenWords(page.tree, nodes[at - 1], node);
        return (
          <Fragment key={`${node.kind} ${node.id}`}>
            <div className={styles.link}>
              {between !== null && <span className={styles.says}>{between}</span>}
              <AddHere page={page} place={nodes[at - 1]?.id ?? first} />
            </div>
            <Card page={page} node={node} />
            {node.kind === "step" && node.paths.length > 0 && <Split page={page} paths={node.paths} />}
          </Fragment>
        );
      })}
    </div>
  );
}

/** A fall-off's own steps, beside the path it leaves. */
function Side({ page, drop }: { page: FlowPage; drop: Drop }) {
  return (
    <section className={styles.side}>
      <div className={styles.sideHead}>
        <Icon d={ACTION_ICONS.logOut} size="xs" />
        <span>{fallWords(drop.fall)}</span>
      </div>
      <Column page={page} nodes={drop.steps ?? []} first={`fall:${drop.fall.id}`} />
    </section>
  );
}

/** The bar over a split's paths, and the one under those that go on, each from the first path's middle to the last's. */
function useBars(joins: readonly boolean[]) {
  const box = useRef<HTMLDivElement>(null);
  const going = joins.join(" ");
  useLayoutEffect(() => {
    const split = box.current;
    if (split === null) return;
    const goesOn = going.split(" ").map((each) => each === "true");
    const measure = () => {
      const arms = [...split.querySelectorAll<HTMLElement>(":scope > [data-arm]")];
      const middles = arms.map((arm) => arm.offsetLeft + arm.offsetWidth / 2);
      const across = (bar: "over" | "under", all: readonly number[]) => {
        const xs = [split.offsetWidth / 2, ...all];
        const left = Math.min(...xs) - 1;
        split.style.setProperty(`--${bar}-left`, `${String(left)}px`);
        split.style.setProperty(`--${bar}-width`, `${String(Math.max(...xs) + 1 - left)}px`);
      };
      across("over", middles);
      across(
        "under",
        middles.filter((_, at) => goesOn[at]),
      );
    };
    // Measured before the first paint, and again as a path folds or the fonts come.
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(split);
    return () => {
      watch.disconnect();
    };
  }, [going]);
  return box;
}

function Split({ page, paths }: { page: FlowPage; paths: readonly Path[] }) {
  const joins = paths.map((path) => !stopsHere(path.steps));
  const box = useBars(joins);
  return (
    <>
      <div className={classes(styles.link, styles.short)} />
      <div ref={box} className={styles.split}>
        <span className={styles.over} />
        {paths.map((path, at) => (
          <Fragment key={path.id}>
            <div className={styles.arm} data-arm="">
              <div className={styles.drop} />
              <div
                className={classes(
                  styles.lane,
                  path.falls.length > 0 && styles.watched,
                  joins[at] !== true && styles.shut,
                )}
              >
                <PathHead page={page} path={path} />
                {page.folded.has(path.id) ? (
                  <>
                    <div className={classes(styles.link, styles.short)} />
                    <Folded page={page} path={path} />
                  </>
                ) : (
                  <Column page={page} nodes={path.steps} first={`path:${path.id}`} />
                )}
                {joins[at] === true && <div className={styles.tail} />}
              </div>
              {joins[at] === true && <div className={styles.drop} />}
            </div>
            {path.falls.map((drop) =>
              drop.steps === null ? null : <Side key={drop.fall.id} page={page} drop={drop} />,
            )}
          </Fragment>
        ))}
        {joins.includes(true) && <span className={styles.under} />}
      </div>
    </>
  );
}
