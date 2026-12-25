// A flow on a phone: a step a row from the top down, each path indented under its condition. A laptop draws the same
// steps on a canvas (./FlowCanvas.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { classes } from "@maneman/ui/classes";
import { Icon } from "@maneman/ui/Icon";
import { Panel } from "@maneman/ui/Panel";
import { Pressable } from "@maneman/ui/Pressable";
import { flowPage as copy, flows } from "../content/flows.ts";
import { AddStep } from "./AddMenu.tsx";
import {
  Changed,
  FallRow,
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
import { otherWay, type Drop, type Path, type TreeNode, type WorkStep } from "./flow-tree.ts";
import { isChosen, isSwapped, type FlowPage } from "./flow-view.ts";
import { askWords, nameWords, placeWords, startWords, waitWords } from "./step-words.ts";
import styles from "./flow-rows.module.css";

function StepWords({ page, step, hasPaths }: { page: FlowPage; step: WorkStep; hasPaths: boolean }) {
  if (step.kind === "branch") {
    return (
      <span>
        <span className={styles.title}>{askWords(page.flow, step.id)}</span>
        <span className={styles.badge}>
          <StepBadge page={page} step={step} />
        </span>
      </span>
    );
  }
  if (step.kind === "wait") {
    const here = page.flow.waiting[step.id] ?? 0;
    return (
      <span>
        {waitWords(page.flow, step)}
        {here > 0 && <span className={styles.sub}>{flows.waiting(here)}</span>}
        {otherWay(step) !== null && !hasPaths && <span className={styles.sub}>{copy.pastEnds}</span>}
        {isSwapped(page.flow, step.id) && <span className={styles.swapped}>{copy.isSwapped}</span>}
      </span>
    );
  }
  return (
    <span className={step.off === true ? styles.off : undefined}>
      <span className={styles.title}>{nameWords(page.flow, step)}</span>
      <KindLine page={page} step={step} className={styles.line} />
      <span className={styles.line}>{lineOf(page, step)}</span>
      <Held page={page} step={step} className={styles.held} />
      <span className={styles.badge}>
        <StepBadge page={page} step={step} />
      </span>
    </span>
  );
}

function Row({ page, node }: { page: FlowPage; node: TreeNode }) {
  const icon = (
    <span className={styles.icon}>
      <Icon d={STEP_ICONS[node.kind === "step" ? node.step.kind : node.kind]} size="xs" />
    </span>
  );
  if (node.kind === "end") {
    return (
      <div className={styles.row} data-step={node.id}>
        {icon}
        <span className={styles.sub}>{node.words}</span>
      </div>
    );
  }
  if (node.kind === "jump") {
    return (
      <Pressable
        className={styles.row}
        data-jump=""
        onClick={() => {
          page.go(node.id);
        }}
      >
        {icon}
        <span>{copy.goesTo(placeWords(page.flow, node.id))}</span>
      </Pressable>
    );
  }
  const { step } = node;
  return (
    <Pressable
      className={classes(styles.row, (isChosen(page, "step", step.id) || page.lit === step.id) && styles.lit)}
      data-step={step.id}
      onClick={() => {
        page.choose({ kind: "step", id: step.id });
      }}
    >
      {icon}
      <StepWords page={page} step={step} hasPaths={node.paths.length > 0} />
      <span className={styles.marks}>
        <Changed page={page} part={step.id} />
        <Lock page={page} step={step.id} />
      </span>
    </Pressable>
  );
}

function PathSteps({ page, path }: { page: FlowPage; path: Path }) {
  if (page.folded.has(path.id)) return <Folded page={page} path={path} />;
  if (path.steps.length > 0) return <Rows page={page} nodes={path.steps} />;
  return (
    <p className={styles.goesOn}>
      <Icon d={ACTION_ICONS.chevronRight} size="xs" />
      <span>{copy.goesOnTo(placeWords(page.flow, path.to))}</span>
    </p>
  );
}

/** A fall-off's own steps, under the path it leaves. */
function Side({ page, drop }: { page: FlowPage; drop: Drop }) {
  return (
    <div>
      <div className={styles.sideHead}>
        <Icon d={ACTION_ICONS.logOut} size="xs" />
        <span>{fallWords(drop.fall)}</span>
      </div>
      <div className={classes(styles.path, styles.dashed)}>
        <Rows page={page} nodes={drop.steps ?? []} />
      </div>
    </div>
  );
}

function PathRows({ page, path }: { page: FlowPage; path: Path }) {
  return (
    <div>
      <PathHead page={page} path={path} bar />
      <div className={styles.path}>
        <PathSteps page={page} path={path} />
        {path.falls.map((drop) => (drop.steps === null ? null : <Side key={drop.fall.id} page={page} drop={drop} />))}
      </div>
    </div>
  );
}

function Rows({ page, nodes }: { page: FlowPage; nodes: readonly TreeNode[] }) {
  return (
    <ol className={styles.rows}>
      {nodes.map((node, at) => {
        const between = betweenWords(page.tree, nodes[at - 1], node);
        return (
          <li key={`${node.kind} ${node.id}`}>
            {between !== null && <p className={styles.says}>{between}</p>}
            <Row page={page} node={node} />
            {node.kind === "step" && node.paths.map((path) => <PathRows key={path.id} page={page} path={path} />)}
          </li>
        );
      })}
    </ol>
  );
}

export function FlowRows({ page }: { page: FlowPage }) {
  const { flow, tree, chosen } = page;
  return (
    <Panel titleId="flow-steps" title={copy.steps}>
      <div className={styles.box}>
        <Pressable
          className={classes(styles.row, chosen?.kind === "start" && styles.lit)}
          data-step="start"
          onClick={() => {
            page.choose({ kind: "start" });
          }}
        >
          <span className={styles.icon}>
            <Icon d={ACTION_ICONS.play} size="xs" />
          </span>
          <span className={styles.title}>{startWords(flow)}</span>
        </Pressable>
        {tree.falls.length > 0 && (
          <div className={styles.anyTime}>
            <span className={styles.anyHead}>{copy.atAnyStep}</span>
            {tree.falls.map((drop) => (
              <FallRow key={drop.fall.id} page={page} drop={drop} whole />
            ))}
            {tree.asides.map((path) => (
              <div key={path.id} className={styles.aside}>
                <PathRows page={page} path={path} />
              </div>
            ))}
          </div>
        )}
        <Rows page={page} nodes={tree.steps} />
        <AddStep page={page} />
      </div>
    </Panel>
  );
}
