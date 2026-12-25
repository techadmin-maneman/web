import { dataChanged } from "@maneman/ui/useLoad";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { takeSignInMark } from "@maneman/web-kit/access";
import { reportUncaughtErrors } from "@maneman/web-kit/client-errors";
import { keepUpToDate } from "@maneman/web-kit/sw-update";
import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { keptLanguage } from "./lang/kept.ts";
import { ActionTips } from "@maneman/ui/ActionTips";
import { ErrorBoundary } from "./frame/ErrorBoundary.tsx";
import "./styles/global.css";

reportUncaughtErrors();
takeSignInMark();

// The library's page (packages/ui/shown/LibraryPage.tsx) is built into local builds alone: elsewhere the condition is
// false when the build writes it, so its import is dropped with it.
const LibraryPage =
  import.meta.env.MM_ENV === "local"
    ? lazyScreen(() => import("@maneman/ui/shown").then((module) => module.LibraryPage))
    : null;

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");
const shell = root;

function draw(): void {
  createRoot(shell).render(
    <StrictMode>
      <ErrorBoundary>
        {LibraryPage !== null && window.location.pathname === "/_kit" ? (
          <Suspense fallback={null}>
            <LibraryPage look="tech" />
          </Suspense>
        ) : (
          <App />
        )}
        <ActionTips held={false} />
      </ErrorBoundary>
    </StrictMode>,
  );
}

// The language the phone kept, before the first screen is drawn, so it opens in it.
keptLanguage();
draw();

// The service worker keeps the shell, so a phone in a basement can close the app
// and reopen it on the day its store kept (apps/tech/sw/sw.ts), and a new build waits for
// the app to take it (packages/web-kit/sw-update.ts). A build has one; Vite's
// development server does not.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  keepUpToDate().catch(() => {
    // Without it the app still works while it stays open, on its own store.
  });
  // A push the worker showed: everything read again, the alerts with it (docs/decisions/0250-guides-and-alerts.md).
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (
      typeof event.data === "object" &&
      event.data !== null &&
      "kind" in event.data &&
      event.data.kind === "mm-alerts"
    ) {
      dataChanged();
    }
  });
}
