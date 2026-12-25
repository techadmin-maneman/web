// Operations · Counts (docs/decisions/0185-cycle-counts.md): the count tasks in the caller's places, each opened to be
// counted, counted again or signed off; and each item's count class, a view of its own.

import { DrawerButton } from "@maneman/ui/DrawerButton";
import form from "@maneman/ui/forms.module.css";
import { keepAddress } from "@maneman/ui/page-address";
import { Segmented } from "@maneman/ui/Segmented";
import { Panel } from "@maneman/ui/Panel";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { useRowPanel } from "@maneman/ui/useRowPanel";
import { useRef, useState } from "react";
import { counts as copy } from "../content/counts.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { CountClasses, type CountTask, type CountTasks } from "./CountClasses.tsx";
import { CountList, type Chip } from "./CountList.tsx";
import { countsApi } from "./counts-api.ts";
import { CountTaskPanel, headingOf } from "./CountTask.tsx";
import { StartCount } from "./StartCount.tsx";

const loadTasks = () => countsApi.countTasks();

type View = "tasks" | "classes";

/** The address names the classes, "/counts?tab=classes", so the page read again in place opens on them still. */
const TAB = "tab";
const CLASSES: View = "classes";

function keepView(view: View): void {
  const address = new URL(window.location.href);
  if (view === CLASSES) address.searchParams.set(TAB, view);
  else address.searchParams.delete(TAB);
  keepAddress(address.pathname + address.search + address.hash);
}

const viewHere = (): View => (new URLSearchParams(window.location.search).get(TAB) === CLASSES ? CLASSES : "tasks");

function useView() {
  const [view, show] = useState<View>(viewHere);
  const setView = (next: View) => {
    keepView(next);
    show(next);
  };
  return [view, setView] as const;
}

/** The page's two views, and how many each holds once that is read. */
function ViewChoice(props: {
  readonly view: View;
  readonly held?: readonly [number, number];
  readonly onView?: (view: View) => void;
  readonly waiting?: boolean;
}) {
  const { held } = props;
  return (
    <Toolbar label={copy.show} waiting={props.waiting ?? false}>
      <Segmented
        label={copy.show}
        options={[
          held === undefined ? ["tasks", copy.title] : ["tasks", copy.title, held[0]],
          held === undefined ? ["classes", copy.classesTitle] : ["classes", copy.classesTitle, held[1]],
        ]}
        value={props.view}
        onChange={(next) => {
          props.onView?.(next);
        }}
      />
    </Toolbar>
  );
}

function Loaded(props: {
  readonly countTasks: CountTasks;
  readonly due: number;
  readonly onCountTasks: (countTasks: CountTasks) => void;
  readonly onReread: () => void;
}) {
  const { countTasks } = props;
  const { open, setOpen, panelId, opener } = useRowPanel();
  const [view, setView] = useView();
  const [chip, setChip] = useState<Chip>("due");
  // A count just started is in the list only once it is read again.
  const [started, setStarted] = useState<CountTask | null>(null);
  const opened = [...countTasks.tasks, ...(started === null ? [] : [started])].find((task) => task.id === open);
  const chips = useRef<HTMLDivElement>(null);
  const access = useAccess();
  /** A count that moved on is under another chip, its row gone: the keyboard goes to the chip shown. */
  const close = () => {
    goOnFrom(() => chips.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? null);
    setOpen(null);
  };
  return (
    <div className={form.screen}>
      {access.mayCall("POST /api/count-tasks") && (
        <PageActions>
          <DrawerButton label={copy.startTitle} variant="primary">
            {(done) => (
              <StartCount
                countTasks={countTasks}
                onStarted={(task) => {
                  done();
                  setView("tasks");
                  setChip("due");
                  setStarted(task);
                  setOpen(task.id);
                  props.onReread();
                }}
              />
            )}
          </DrawerButton>
        </PageActions>
      )}
      <ViewChoice view={view} held={[props.due, countTasks.classes.length]} onView={setView} />
      {view === "classes" ? (
        <CountClasses
          countTasks={countTasks}
          mayChange={access.mayCall("POST /api/consumables/{code}/count-class")}
          onChanged={props.onCountTasks}
        />
      ) : (
        <CountList tasks={countTasks.tasks} chip={chip} onChip={setChip} opener={opener} chips={chips} />
      )}
      {open !== null && (
        <CountTaskPanel
          key={open}
          id={open}
          heading={opened === undefined ? copy.title : headingOf(opened)}
          panelId={panelId}
          onChanged={props.onReread}
          onClose={close}
        />
      )}
    </div>
  );
}

export function CountsScreen() {
  const [loaded, retry, setCountTasks, reread] = useLoad(loadTasks);
  const due = loaded.state === "loaded" ? loaded.value.tasks.filter((task) => task.state !== "done").length : 0;
  const mayStart = useAccess().mayCall("POST /api/count-tasks");
  useHeaderSub(due === 0 ? undefined : copy.due(due));
  if (loaded.state !== "loaded") {
    const view = viewHere();
    const [titleId, title] = view === CLASSES ? ["count-classes", copy.classesTitle] : ["count-tasks", copy.title];
    return (
      <div className={form.screen}>
        <WaitingAction loaded={loaded} label={copy.startTitle} may={mayStart} />
        <ViewChoice view={view} waiting />
        <Panel titleId={titleId} title={title}>
          <PanelWaits loaded={loaded} onRetry={retry} />
        </Panel>
      </div>
    );
  }
  return <Loaded countTasks={loaded.value} due={due} onCountTasks={setCountTasks} onReread={() => void reread()} />;
}
