import { lazyScreen } from "@maneman/ui/lazyScreen";
import { reportUncaughtErrors } from "@maneman/web-kit/client-errors";
import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { applyTheme, keptTheme } from "./lib/theme.ts";
import { AppBoundary } from "./frame/ErrorBoundary.tsx";
import { ActionTips } from "@maneman/ui/ActionTips";
import { IconActions } from "@maneman/ui/icon-actions";
import "./styles/global.css";

reportUncaughtErrors();
// The theme chosen in this browser, before anything is drawn.
applyTheme(keptTheme());

// The library's page (packages/ui/shown/LibraryPage.tsx) is built into local builds alone: elsewhere the condition is
// false when the build writes it, so its import is dropped with it.
const LibraryPage =
  import.meta.env.MM_ENV === "local"
    ? lazyScreen(() => import("@maneman/ui/shown").then((module) => module.LibraryPage))
    : null;

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");
// A page's main act is in words, any other its verb's icon, its words its name and its tip
// (docs/decisions/0460-the-main-act-in-words.md).
createRoot(root).render(
  <StrictMode>
    <IconActions.Provider value>
      <AppBoundary>
        {LibraryPage !== null && window.location.pathname === "/_kit" ? (
          <Suspense fallback={null}>
            <LibraryPage look="ops" />
          </Suspense>
        ) : (
          <App />
        )}
      </AppBoundary>
      <ActionTips />
    </IconActions.Provider>
  </StrictMode>,
);
