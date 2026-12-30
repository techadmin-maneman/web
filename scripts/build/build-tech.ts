// Builds the technician app for one environment into apps/tech/dist/<environment>,
// with its _headers (docs/decisions/0026-hosts-and-surfaces.md). Production is
// refused while its copy is marked PLACEHOLDER, and a build fails whose first
// screen loads over 148 KB of gzipped JavaScript, or 173 KB with what a signed-in
// technician waits for, or a stylesheet over 29 KB, or whose service worker keeps over 260 KB
// (scripts/lib/spa-build.ts, docs/decisions/0284-the-first-screen-and-the-precache.md).
//
//   npm run build:tech -- --env staging

import { headersFile } from "@maneman/web-kit/headers";
import { TECHNICIAN_APP_POLICY } from "../../apps/tech/headers.ts";
import { buildOptions, buildSpa } from "../lib/spa-build.ts";

buildSpa(
  {
    app: "tech",
    label: "the technician app",
    headers: headersFile(TECHNICIAN_APP_POLICY),
    landing: "SignIn",
    signedIn: { chunk: "SignedIn", budgetBytes: 173 * 1024 },
    stylesheetBytes: 29 * 1024,
  },
  buildOptions("build-tech"),
);
