// Operations · Counts (docs/decisions/0185-cycle-counts.md): the count tasks in the caller's places, each opened to be
// counted, counted again or signed off; and each item's count class, a view of its own.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import form from "@maneman/ui/forms.module.css";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { useRowPanel } from "@maneman/ui/useRowPanel";
import { useRef, useState } from "react";
import { counts as copy } from "../content/counts.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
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
  window.history.replaceState(window.history.state, "", address.pathname + address.search + address.hash);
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
    setOpen(null);
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      chips.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    });
  };
  return (
    <div className={form.screen}>
      {access.mayCall("POST /api/count-tasks") && (
        <PageActions>
          <DrawerButton icon={ACTION_ICONS.clipboardCheck} label={copy.startTitle} variant="primary">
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
      <Toolbar label={copy.show}>
        <Segmented
          label={copy.show}
          options={[
            ["tasks", copy.title, props.due],
            ["classes", copy.classesTitle, countTasks.classes.length],
          ]}
          value={view}
          onChange={setView}
        />
      </Toolbar>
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
  useHeaderSub(due === 0 ? undefined : copy.due(due));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return <Loaded countTasks={loaded.value} due={due} onCountTasks={setCountTasks} onReread={() => void reread()} />;
}
