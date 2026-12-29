import { reportUncaughtErrors } from "@maneman/web-kit/client-errors";
import { answerTheWorker } from "@maneman/web-kit/mid-act";
import { StrictMode, Suspense, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { applyTheme, keptTheme } from "./lib/theme.ts";
import { AppBoundary } from "./frame/ErrorBoundary.tsx";
import { BarPlace } from "@maneman/ui/bar-place";
import { UnderForm } from "@maneman/ui/form-bar";
import { keepTheKeyboard } from "@maneman/ui/keyboard-kept";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { pressRows } from "@maneman/ui/row-press";
import { refuseSecondTaps } from "@maneman/ui/second-tap";
import { IconActions, UndoOut } from "@maneman/ui/icon-actions";
import { useUndoOut } from "@maneman/ui/undo-out";
import "./styles/global.css";

reportUncaughtErrors();
keepTheKeyboard();
refuseSecondTaps();
pressRows(document.body);
// A tap on a notification asks before it leaves a page with words in it (packages/web-kit/sw-open.ts).
if ("serviceWorker" in navigator) answerTheWorker();
// The theme chosen in this browser, before anything is drawn.
applyTheme(keptTheme());

/** Beside the first page, which is drawn without waiting for the words of its icons, and stands where they never come. */
const ActionTips = lazyScreen<{ late?: boolean }>(() =>
  import("@maneman/ui/ActionTips").then(
    (module) => module.ActionTips,
    () => () => null,
  ),
);

/** Every button of the console waits while an Undo is on its way. */
function WaitsForUndo({ children }: { readonly children: ReactNode }) {
  return <UndoOut value={useUndoOut()}>{children}</UndoOut>;
}

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");
// A page's main act is in words, any other its verb's icon, its words its name and its tip
// (docs/decisions/0460-the-main-act-in-words.md).
createRoot(root).render(
  <StrictMode>
    <IconActions.Provider value>
      <AppBoundary>
        <WaitsForUndo>
          <BarPlace value={UnderForm}>
            <App />
          </BarPlace>
        </WaitsForUndo>
        <Suspense fallback={null}>
          <ActionTips late />
        </Suspense>
      </AppBoundary>
    </IconActions.Provider>
  </StrictMode>,
);
