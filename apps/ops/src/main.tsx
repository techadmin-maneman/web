import { reportUncaughtErrors } from "@maneman/web-kit/client-errors";
import { answerTheWorker } from "@maneman/web-kit/mid-act";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { applyTheme, keptTheme } from "./lib/theme.ts";
import { AppBoundary } from "./frame/ErrorBoundary.tsx";
import { ActionTips } from "@maneman/ui/ActionTips";
import { keepTheKeyboard } from "@maneman/ui/keyboard-kept";
import { IconActions } from "@maneman/ui/icon-actions";
import "./styles/global.css";

reportUncaughtErrors();
keepTheKeyboard();
// Fetched behind the first screen, which has its own script's room to keep to (scripts/build/build-ops.ts). Without it a
// second tap counts as any other.
import("@maneman/ui/second-tap")
  .then(({ refuseSecondTaps }) => {
    refuseSecondTaps();
  })
  .catch(() => undefined);
// A tap on a notification asks before it leaves a page with words in it (packages/web-kit/sw-open.ts).
if ("serviceWorker" in navigator) answerTheWorker();
// The theme chosen in this browser, before anything is drawn.
applyTheme(keptTheme());

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");
// A page's main act is in words, any other its verb's icon, its words its name and its tip
// (docs/decisions/0460-the-main-act-in-words.md).
createRoot(root).render(
  <StrictMode>
    <IconActions.Provider value>
      <AppBoundary>
        <App />
      </AppBoundary>
      <ActionTips />
    </IconActions.Provider>
  </StrictMode>,
);
