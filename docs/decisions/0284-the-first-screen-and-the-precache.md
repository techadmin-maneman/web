# 0284. A phone app's budget counts its first screen, and its precache has a ceiling of its own

- Status: accepted
- Date: 2026-11-19
- Topic: Platform
- Amends [0281](0281-the-consoles-first-load-counts-today.md) and [0023](0023-launch-hardening.md) on what a phone app's 200 KB budget counts

## Context

A phone app with a service worker, the technician's and the client's, counted every script its worker keeps against
its 200 KB budget, since a first visit fetches them all. The technician app shipped as one script of 200.0 KB, at its
budget, and its first screen painted at 2.42 s against 2.5 s on staging (finding C-014): the sign-in downloaded the
camera, the steps and the guides before it drew. Splitting the app so its first screen loads less made it fail its
budget, because the parts compress less well apart and the worker still fetches every one: 207.1 KB in all, for a first
screen of 147.1 KB.

The owner chose, 19 November, to count the first screen against the budget and to hold everything the worker keeps to a
ceiling of its own.

## Decision

1. **A phone app's 200 KB budget counts what its first screen loads:** the page's scripts and every script they import as
   they load, as the console's 150 KB already does (0281). A part loaded later is not counted there.
2. **What a service worker keeps has a ceiling of its own, 260 KB gzipped:** every script it keeps, and the worker. A first
   visit fetches it after the first screen has drawn, and a phone keeps it for working without signal.
3. **The technician app loads every screen behind Today the first time one opens**, in one part, fetched as soon as Today
   has drawn ([0464](0464-one-message-one-question.md)). On the day of this decision it was two, its first screen loaded
   147.1 KB, and its worker kept 207.1 KB.
4. **What shows and does nothing without signal is not kept, but the sign-in is.** What the technician app's kit draws is a
   part of its own, fetched from the network once Today has drawn. Without signal the kit says it did not come and has the
   way to try again. A phone still on the last build, whose file a release took off the network, goes on to the new build
   first (`apps/tech/src/lib/parts.ts`). The sign-in is in the first script, so no file that does not come can keep a
   technician out. Every screen of a visit stays kept. The build stops where a kept file waits for one that is not.
   The network answers a file it does not have with the app's page, for the browser to keep a year; the worker asks for it
   once more past the browser's cache, and answers what is still not the file as a failure, which nothing keeps
   (`packages/web-kit/sw-shell.ts`).
5. **The technician app's kept code is in three files**, each module with the first part to import it
   (`apps/tech/vite.config.ts`): split wherever two parts share something, it was 5 KB more. With both, its worker keeps
   252.3 KB.

## Consequences

- The build says both figures for a phone app and stops on either over its budget.
- A screen opened for the first time with no signal and before the worker has kept it shows the app's loading state,
  then the page reloads to the new release if its parts have gone (`loadOrReload`), as a lazy screen does in the
  console.
- The client app's first screen is its page and Home, where a signed-in client opens (`landing: "HomeScreen"`): 133.4 KB
  counted, and its worker keeps 190.3 KB, both within the new figures, with no change to the app.
- PostHog's chunks (`packages/web-kit/usage-chunk.ts`) are neither counted nor kept: they load from the network once
  the page has settled, as there is nothing to measure without signal, and each is held to a budget of its own.
