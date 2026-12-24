// One flow's page (docs/decisions/0436-flows-as-data.md): its name, standing and who is in it in the head, and its steps
// beneath, on a canvas or, on a phone, a list.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Notice } from "@maneman/ui/Notice";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { editing as words } from "../content/flow-drawers.ts";
import { flowPage as copy, flows } from "../content/flows.ts";
import { useRecordHead, useRecordTitle } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { useIsPhone } from "../lib/media.ts";
import { flowPath, settingsPath } from "../route.ts";
import { AddDrawer } from "./AddDrawer.tsx";
import { addsIn, type Adding, type AddKind } from "./adding.ts";
import { FlowActions } from "./FlowActions.tsx";
import { FlowCanvas } from "./FlowCanvas.tsx";
import { FlowRows } from "./FlowRows.tsx";
import type { Editing } from "./editing.ts";
import { JustMade } from "./JustMade.tsx";
import { foldable, foldedAtFirst, pathsAround, treeOf } from "./flow-tree.ts";
import { viewOf, type Chosen, type Flow, type FlowPage, type FlowView, type Shown } from "./flow-view.ts";
import { flowsApi } from "./flows-api.ts";
import { flowReaches, waitWords } from "./step-words.ts";
import { StepDrawer } from "./StepDrawer.tsx";
import { placesIn } from "./drawer-words.ts";
import { useEditing } from "./useEditing.ts";
import styles from "./flow-screen.module.css";

const drawnAt = (step: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-step="${CSS.escape(step)}"]`);

const without = (all: ReadonlySet<string>, gone: readonly string[]): ReadonlySet<string> =>
  new Set([...all].filter((each) => !gone.includes(each)));

/** Scrolls the nearest of what holds an element that scrolls: the canvas, or on a phone the console's own frame. */
function scrollBeside(element: HTMLElement, left: number, top: number): void {
  let holder = element.parentElement;
  while (holder !== null && !/auto|scroll/.test(getComputedStyle(holder).overflowY)) holder = holder.parentElement;
  (holder ?? globalThis).scrollBy({ left, top, behavior: "instant" });
}

/** Where a path's head stood as it was folded or opened, and whether the keyboard was on the card that opens it. */
interface Pressed {
  readonly head: string;
  readonly left: number;
  readonly top: number;
  readonly wasOnCard: boolean;
}

const NOTHING: ReadonlyMap<string, readonly AddKind[]> = new Map();

/** The step a link names, as Find a setting's does (../SettingsHub.tsx); null where the flow has none of that name. */
function stepLinked({ definition }: FlowView): string | null {
  const named = window.location.hash.slice(1);
  return definition.steps.find(({ id }) => id === named)?.id ?? null;
}

/** What of the flow is open, folded and gone to. */
function useFlowPage(flow: FlowView, editing: Editing | null, reread: () => Promise<void>) {
  const tree = useMemo(() => treeOf(flow), [flow]);
  const [linked] = useState(() => stepLinked(flow));
  const [chosen, choose] = useState<Chosen | null>(linked === null ? null : { kind: "step", id: linked });
  const adds = useMemo(() => (editing === null ? NOTHING : addsIn({ flow, tree, editing })), [flow, tree, editing]);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => {
    const shut = foldedAtFirst(tree.steps);
    return linked === null ? shut : without(shut, pathsAround(tree, linked));
  });
  // Each press goes there again, so the step is held in an object of its own.
  const [gone, setGone] = useState<{ readonly to: string } | null>(linked === null ? null : { to: linked });
  const pressed = useRef<Pressed | null>(null);

  // A path folded or opened keeps its head where it was pressed, and the keyboard, whose card has gone, by it.
  useLayoutEffect(() => {
    const was = pressed.current;
    pressed.current = null;
    const head = was === null ? null : drawnAt(was.head);
    if (was === null || head === null) return;
    const { left, top } = head.getBoundingClientRect();
    scrollBeside(head, left - was.left, top - was.top);
    if (was.wasOnCard) head.querySelector<HTMLElement>("[data-fold]")?.focus({ preventScroll: true });
  }, [folded]);
  useLayoutEffect(() => {
    const step = gone === null ? null : drawnAt(gone.to);
    step?.scrollIntoView({ block: "center", inline: "center" });
    step?.focus({ preventScroll: true });
  }, [gone]);

  const places = useMemo(() => new Map(adds.size === 0 ? [] : placesIn(flow, tree)), [adds, flow, tree]);
  const page: FlowPage = {
    flow,
    places,
    tree,
    editing,
    reread,
    chosen,
    choose,
    adds,
    adding,
    add: (what) => {
      choose(null);
      setAdding(what);
    },
    folded,
    fold: (path) => {
      const head = `path:${path}`;
      const at = drawnAt(head)?.getBoundingClientRect();
      const card = drawnAt(`folded:${path}`);
      const wasOnCard = card !== null && card === document.activeElement;
      pressed.current = at === undefined ? null : { head, left: at.left, top: at.top, wasOnCard };
      setFolded((was) => (was.has(path) ? without(was, [path]) : new Set([...was, path])));
    },
    lit: gone?.to ?? null,
    go: (step) => {
      setFolded((was) => without(was, pathsAround(tree, step)));
      setGone({ to: step });
    },
  };
  const foldAll = (isShut: boolean) => {
    setFolded(new Set(isShut ? foldable(tree.steps).map(({ id }) => id) : []));
  };
  return { page, foldAll };
}

function Steps(props: { flow: FlowView; editing: Editing | null; reread: () => Promise<void> }) {
  const { page, foldAll } = useFlowPage(props.flow, props.editing, props.reread);
  const isPhone = useIsPhone();
  return (
    <>
      {/* Before the steps, as what was refused of it is said there, in sight. */}
      {page.adding !== null && <AddDrawer key={JSON.stringify(page.adding)} page={page} adding={page.adding} />}
      {isPhone ? <FlowRows page={page} /> : <FlowCanvas page={page} foldAll={foldAll} />}
      {page.chosen !== null && <StepDrawer key={JSON.stringify(page.chosen)} page={page} chosen={page.chosen} />}
    </>
  );
}

/** What is out of order: the first two waits that are, by their own words, or that something is. */
function orderWords(flow: FlowView): string {
  const waits = flow.definition.steps.filter((step) => step.kind === "wait");
  const [first] = flow.swapped;
  const [wait, before] = [first?.step, first?.before].map((id) => waits.find((step) => step.id === id));
  if (wait === undefined || before === undefined) return flows.hasOutOfOrder(flow.name);
  return flows.swapped(waitWords(flow, wait), waitWords(flow, before));
}

const SHOWN = [
  ["draft", words.versions.draft],
  ["live", words.versions.live],
] as const;

function FlowRecord({ flow, reread }: { flow: Flow; reread: () => Promise<void> }) {
  const [asked, setAsked] = useState<Shown>("draft");
  const hasDraft = flow.versions.some((version) => version.published_at === null);
  // With no draft there is one version to see, so a draft made next, by anyone, is what the page goes on to show.
  if (!hasDraft && asked === "live") setAsked("draft");
  const view = useMemo(() => viewOf(flow, asked), [flow, asked]);
  // What is live is changed only where there is no draft, which the first change makes.
  const editing = useEditing(flow, hasDraft && asked === "live" ? null : view, reread);
  useRecordTitle(flow.name);
  useRecordHead(
    useMemo(() => {
      const isNew = flow.version === null;
      const turned = flow.on ? "on" : "off";
      const standing = isNew ? "unpublished" : turned;
      const tone = flow.on && !flow.locked ? "done" : "neutral";
      const changes = flow.draft_state?.changes.length ?? 0;
      const published = flow.versions.find(({ version }) => version === flow.version)?.published_at ?? null;
      return {
        icon: ACTION_ICONS.merge,
        badges: [
          {
            words: flows.status[flow.locked ? "locked" : standing],
            tone: isNew ? "attention" : tone,
          },
          ...(changes === 0 ? [] : [{ words: flows.notPublished(changes), tone: "attention" } as const]),
        ],
        facts: [
          ...(view === null ? [] : [flowReaches(view.definition.steps)]),
          ...(flow.in_it === null
            ? []
            : [flow.nobody_yet ? flows.nobodyYet : flows.inItNow(flow.in_it, flow.on_older)]),
          ...(flow.locked || published === null ? [] : [flows.published(published)]),
        ],
      };
    }, [flow, view]),
  );
  if (view === null) return <EmptyState look="panel" line={copy.unreadable} />;
  return (
    <div className={styles.page}>
      <FlowActions flow={flow} reread={reread} />
      <JustMade path={flowPath(flow.id)} />
      {view.isOutOfOrder && <Notice tone="warning">{orderWords(view)}</Notice>}
      {hasDraft && flow.version !== null && (
        <Segmented label={words.version} options={SHOWN} value={asked} onChange={setAsked} />
      )}
      <Steps flow={view} editing={editing} reread={reread} />
    </div>
  );
}

/** A link that names no flow, as a supplier's says it (../suppliers/SupplierScreen.tsx). */
function NoFlow() {
  return (
    <section className={styles.missing} aria-label={copy.missing}>
      <h2 className={styles.missingName}>{copy.missing}</h2>
      <OpsLink className={styles.missingBack} to={settingsPath("flows")}>
        {copy.find}
      </OpsLink>
    </section>
  );
}

export function FlowScreen({ flowId }: { flowId: string }) {
  const [loaded, retry, , reread] = useLoad(
    useCallback(() => flowsApi.flow(flowId), [flowId]),
    `flow ${flowId}`,
  );
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") {
    return loaded.notFound ? <NoFlow /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  }
  return <FlowRecord key={flowId} flow={loaded.value.flow} reread={reread} />;
}
