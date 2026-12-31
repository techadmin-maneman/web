// The app's pages, by path. Links change the path without a reload; the Worker
// answers every path with the app, so a page can be opened directly.
//
//   /                        Today: the day's next job, the rest of the day, and tomorrow (a tab)
//   /waiting                 what has not reached us: the photo sets and the queued writes
//   /kit                     the technician's kit (docs/decisions/0164-the-kit-screen.md; a tab)
//   /kit/request             their request of ops for items (docs/decisions/0378-tools-and-kits.md)
//   /week                    Schedule: today and the six days after it, today down the hours (a tab)
//   /week/:date              Schedule on another of those days, or a day of a past week (ADR 0298)
//   /week/:date/:id          a later day's job, read-only
//   /alerts                  Alerts: the inbox and the kinds on, from Today's bell and from Me
//   /guides                  Guides: each kind of visit's steps, from Me
//   /guides/:type            one kind of visit's guide
//   /guides/:type/:task      one of its tasks, read-only
//   /me                      Me: their month, their leave, what waits to send, ops, and signing out (a tab)
//   /leave                   their asks for leave, and a new one
//   /payslips                each month's payslip, its net pay, and its PDF
//   /jobs/:id                one job's card, and the evidence chain
//   /jobs/:id/options        a consultation's packages and prices, and the client's try-on looks
//   /jobs/:id/history        the client's alerts and their earlier visits (ADR 0242)
//   /jobs/:id/door           at the door once checked in: the wait and a no-show's evidence (ADR 0243)
//   /jobs/:id/plan           the visit's screens, done, under way and to do (ADR 0244)
//   /jobs/:id/before-photos  step 1, the five before angles
//   /jobs/:id/checklist      step 2
//   /jobs/:id/consumables    step 3
//   /jobs/:id/piece          step 4, a replacement's and a first fit's only
//   /jobs/:id/profile        the client's hair profile: a consultation's, a one visit's and a first fit's (ADR 0106)
//   /jobs/:id/after-photos   step 5 (the camera again)
//   /jobs/:id/outcome        step 6
//   /jobs/:id/done           the close-out

import { go } from "@maneman/ui/router";
import { VISIT_TYPES, type VisitType } from "@rules/config/visit-types.ts";
import type { Step } from "./api.ts";

/** The router the apps share (packages/ui/router.tsx), so a screen takes its routes and its way between them from here. */
export { follow, go, leaveFor, redirect, usePath } from "@maneman/ui/router";

/** The URL each step is at, and the step each URL means. The API's names, with hyphens. */
export const STEP_PATHS = {
  before_photos: "before-photos",
  checklist: "checklist",
  consumables: "consumables",
  piece: "piece",
  profile: "profile",
  after_photos: "after-photos",
  sign_off: "sign-off",
  outcome: "outcome",
} as const satisfies Partial<Record<Step, string>>;

export type InJobStep = keyof typeof STEP_PATHS;

const STEP_OF = new Map<string, InJobStep>(
  Object.entries(STEP_PATHS).map(([step, segment]) => [segment, step as InJobStep]),
);

export type Route =
  | { readonly page: "today" }
  | { readonly page: "waiting" }
  | { readonly page: "kit" }
  | { readonly page: "kitRequest" }
  | { readonly page: "week"; readonly date: string | null }
  | { readonly page: "preview"; readonly date: string; readonly id: string }
  | { readonly page: "alerts" }
  | { readonly page: "guides" }
  | { readonly page: "guide"; readonly type: VisitType }
  | { readonly page: "guideTask"; readonly type: VisitType; readonly task: string }
  | { readonly page: "leave" }
  | { readonly page: "payslips" }
  | { readonly page: "me" }
  | { readonly page: "job"; readonly id: string }
  | { readonly page: "options"; readonly id: string }
  | { readonly page: "history"; readonly id: string }
  | { readonly page: "door"; readonly id: string }
  | { readonly page: "plan"; readonly id: string }
  | { readonly page: "step"; readonly id: string; readonly step: InJobStep }
  | { readonly page: "done"; readonly id: string };

const isVisitType = (type: string): type is VisitType => (VISIT_TYPES as readonly string[]).includes(type);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TODAY: Route = { page: "today" };

export function routeOf(path: string): Route {
  const [first, second, third, ...rest] = path.split("/").filter((part) => part !== "");
  if (first === undefined || rest.length > 0) return TODAY;
  if (second === undefined) {
    if (first === "waiting") return { page: "waiting" };
    if (first === "week") return { page: "week", date: null };
    if (first === "leave") return { page: "leave" };
    if (first === "payslips") return { page: "payslips" };
    if (first === "me") return { page: "me" };
    if (first === "guides") return { page: "guides" };
    if (first === "alerts") return { page: "alerts" };
    return first === "kit" ? { page: "kit" } : TODAY;
  }
  if (first === "kit") return second === "request" && third === undefined ? { page: "kitRequest" } : TODAY;
  if (first === "guides") {
    if (!isVisitType(second)) return TODAY;
    return third === undefined ? { page: "guide", type: second } : { page: "guideTask", type: second, task: third };
  }
  if (first === "week" && DATE.test(second)) {
    if (third === undefined) return { page: "week", date: second };
    return UUID.test(third) ? { page: "preview", date: second, id: third } : TODAY;
  }
  if (first !== "jobs" || !UUID.test(second)) return TODAY;
  if (third === undefined) return { page: "job", id: second };
  if (third === "done") return { page: "done", id: second };
  if (third === "options") return { page: "options", id: second };
  if (third === "history") return { page: "history", id: second };
  if (third === "door") return { page: "door", id: second };
  if (third === "plan") return { page: "plan", id: second };
  const step = STEP_OF.get(third);
  return step === undefined ? TODAY : { page: "step", id: second, step };
}

export const stepPath = (id: string, step: InJobStep) => `/jobs/${id}/${STEP_PATHS[step]}`;

export const planPath = (id: string) => `/jobs/${id}/plan`;

/** Opens a step from outside the plan, with the plan beneath it, where Back from any step goes. */
export function openStep(id: string, step: InJobStep): void {
  go(planPath(id));
  go(stepPath(id, step));
}
