// Whether a pull request merges itself. A workflow asks this after every run of ci, and when the review or the reviewed
// label comes. A pull request merges when its branch is in this repository, somebody of ours opened it to main, a run
// passed the full suite and the reviewers passed the code, both on its current head, and it is ready for review. One that touches money, personal data, the files that decide this or a workflow, or that
// updates dependencies, also waits for the reviewed label, which a push takes off (.github/workflows/review-label.yml),
// and any pull request can be held by hand with the hold label. Who may give the label is CONTRIBUTING.md's: today
// whoever lands the pull request, after reading it; nothing here checks who.
//
// It imports nothing from node_modules: its job installs nothing.

import { FULL_SUITE_JOB } from "./already-checked.ts";

/** The one branch a pull request merges itself into: the branch rules hold no other. */
const MAIN = "main";

/** What GitHub calls those who can write to the repository. */
const OURS = ["OWNER", "MEMBER", "COLLABORATOR"];

/** Whose dependency updates merge too, once a person has labelled each. No person can take a name ending in [bot]. */
const RENOVATE = "renovate[bot]";

/** The label that keeps any pull request from merging itself, whatever it touches. */
export const HOLD_LABEL = "hold-for-review";

/** The commit status that says the logic, security and UI reviewers passed that commit. */
export const REVIEW_STATUS = "claude-review";

/** The label that says a person has read the pull request's current head. */
export const REVIEWED_LABEL = "reviewed";

/**
 * The label Renovate gives a dependency update (renovate.json). Each waits for review: a poisoned release would
 * otherwise merge and deploy itself.
 */
export const DEPENDENCIES_LABEL = "dependencies";

/** The files that say what is installed. A change to one, in any folder, is a dependency update whatever its labels. */
const DEPENDENCY_FILES = ["package.json", "package-lock.json", "npm-shrinkwrap.json"];

/**
 * Where money or personal data is decided, or which pull requests wait: whole folders where every module is, and the
 * files elsewhere that are.
 * Each entry is the start of a path. A module that reaches the payments provider is covered, which a test holds.
 */
export const SENSITIVE_PATHS = [
  // How every shared part looks, and what judges it
  "docs/fidelity/kit/",
  "e2e/kit/",
  "playwright.kit.config.ts",
  "scripts/ci/kit-pictures.ts",
  "scripts/lib/still.ts",
  "scripts/lib/static-server.ts",
  "e2e/holds.ts",
  // Payments, refunds, credits, discounts, prices, invoices, receipts, and what Books keeps of them
  "src/domain/money/",
  "src/domain/books/",
  "src/domain/no-shows/",
  "src/providers/",
  "src/routes/hooks/",
  "src/scheduled/",
  "src/queues/",
  "src/dependencies",
  "src/http/book-hold",
  "src/http/whatsapp-form",
  "src/domain/booking/holds",
  "src/domain/booking/booked-hold",
  "src/domain/booking/bookings",
  "src/domain/booking/unbooked-holds",
  "src/domain/booking/book-paid-hold",
  "src/domain/booking/give-back",
  "src/domain/booking/hold-link",
  "src/domain/booking/visit-booking",
  "src/domain/booking/held-bookings",
  "src/domain/visits/one-visit",
  "src/policy/upi",
  "src/domain/referrals/referral-grants",
  "src/domain/referrals/partner-statements",
  "src/domain/field/technician-pay",
  "src/domain/field/pay-statement",
  "src/policy/prices",
  "src/policy/prepayment",
  "src/policy/discount-codes",
  "src/policy/no-show",
  "src/policy/referral-reward",
  "src/policy/pay-by-link",
  "src/config/gst",
  // Which payments and refunds count as money held or given back, for every query that asks
  "src/config/statuses",
  "src/routes/ops/credits",
  "src/routes/ops/visits",
  "src/routes/ops/held-bookings",
  "src/routes/ops/upi-payments",
  // A fit booked at the door, sold as a one visit and paid once fitted (docs/decisions/0299-fit-today.md)
  "src/routes/tech/jobs.fit-today",
  "src/domain/booking/fit-today",
  // A demo changed, at the visit, into a service of the client's own hair patch, at a price they agree to and pay by a
  // link (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md)
  "src/routes/tech/jobs.service-instead",
  "src/domain/booking/demo-to-service",
  "src/domain/visits/demo-becomes-service",
  "src/routes/client/own-patch",
  // An add-on to a visit, such as dye: its price, booked with the visit or added there, agreed to and paid by a link of
  // its own, and given back when taken off (docs/decisions/0431-add-ons.md)
  "src/routes/tech/jobs.add-ons",
  "src/routes/client/add-ons",
  "src/routes/ops/services.add-ons",
  "src/domain/booking/add-on",
  "src/domain/visits/add-on-grows-visit",
  "src/policy/add-ons",
  // A one visit's hair system approved and paid for in the client's app before the fit, the fit waiting on it, and
  // the card that says so (docs/decisions/0358-the-fit-is-paid-before-it-starts.md)
  "src/routes/tech/jobs.fit-approval",
  "src/routes/tech/jobs.piece",
  "src/routes/tech/jobs.read",
  "src/routes/client/fit-approvals",
  "src/routes/client/me",
  "src/routes/public/consultations",
  // A service paid for from a public form: its price, who is given its link, the times it is offered at and where the
  // link may lead (docs/decisions/0406-service-your-own-patch.md)
  "src/http/public-form",
  "src/routes/public/open-windows",
  "src/domain/booking/own-patch-from-form",
  "src/domain/booking/known-number",
  "src/domain/booking/public-consultation",
  "src/domain/booking/site-visit",
  "packages/web-kit/razorpay",
  "src/routes/tech/discount-codes",
  // Consent, erasure, deletion, retention and a client's export of their data; clients' chats; the reporting copy
  "src/domain/privacy/",
  "src/domain/care/",
  "src/domain/analytics/",
  "src/domain/clients/profile",
  // Whether a person's number is shown to be theirs, and the record a mistyped one made of them (ADR 0419)
  "src/domain/clients/number-checked",
  "src/routes/schemas/number-checked",
  "src/routes/ops/client-record",
  "src/domain/leads/lead-list",
  "src/policy/consents",
  "src/policy/account-deletion",
  "src/policy/personal-data",
  "src/policy/retention",
  "src/config/notices",
  "src/config/notice-sections",
  "src/config/booking-photo-lines",
  "src/config/look-form",
  "scripts/lib/look-form",
  "src/routes/ops/erasure",
  "src/routes/client/data",
  // Health data
  "src/domain/clients/hair-profiles",
  "src/policy/hair-profile",
  "src/routes/ops/hair-profile",
  "src/routes/schemas/hair-profile",
  // Every table
  "migrations/",
  // Which pull requests wait for a person, what decides it included (a test follows the imports), and every workflow,
  // as each can hold a token or a secret
  "scripts/lib/auto-merge.ts",
  "scripts/lib/already-checked.ts",
  "scripts/ci/auto-merge.ts",
  ".github/workflows/",
] as const;

export interface PullRequest {
  readonly number: number;
  readonly state: string;
  readonly draft: boolean;
  readonly headSha: string;
  /** The state of the head's newest `claude-review` status; null where it has none. */
  readonly review: string | null;
  /** The repository the pull request's branch is in, "owner/name"; null when that fork has been deleted. */
  readonly headRepository: string | null;
  /** The repository the pull request asks to merge into. */
  readonly baseRepository: string;
  /** The branch it asks to merge into. */
  readonly base: string;
  /** Who opened it, and what GitHub says they are to the repository. */
  readonly author: { readonly login: string; readonly association: string };
  readonly labels: readonly string[];
  /** Every path the pull request changes, with a renamed file's old path as well as its new one. */
  readonly files: readonly string[];
}

export interface Run {
  /** Null while it runs. */
  readonly conclusion: string | null;
  readonly headSha: string;
  readonly jobs: readonly { readonly name: string; readonly conclusion: string | null }[];
}

export type Verdict = { readonly merge: true } | { readonly merge: false; readonly reason: string };

function isSensitive(file: string): boolean {
  return SENSITIVE_PATHS.some((path) => file.startsWith(path));
}

export function sensitiveFiles(files: readonly string[]): string[] {
  return files.filter((file) => isSensitive(file));
}

function updatesDependencies(pull: PullRequest): boolean {
  return (
    pull.labels.includes(DEPENDENCIES_LABEL) ||
    pull.files.some((file) => DEPENDENCY_FILES.includes(file.slice(file.lastIndexOf("/") + 1)))
  );
}

export function mergeVerdict(pull: PullRequest, run: Run): Verdict {
  if (pull.headRepository !== pull.baseRepository) {
    return { merge: false, reason: "its branch is in a fork, not this repository" };
  }
  // The repository is public: anyone can open a pull request, to any branch, from a branch already pushed here.
  if (!OURS.includes(pull.author.association) && pull.author.login !== RENOVATE) {
    return { merge: false, reason: "somebody who cannot write to this repository opened it" };
  }
  if (pull.base !== MAIN) return { merge: false, reason: `it asks to merge into another branch than ${MAIN}` };
  if (run.conclusion === null) return { merge: false, reason: "its checks have not ended" };
  if (run.conclusion !== "success") return { merge: false, reason: "the run did not pass" };
  if (pull.state !== "open") return { merge: false, reason: "the pull request is not open" };
  if (pull.draft) return { merge: false, reason: "the pull request is a draft" };
  if (pull.labels.includes(HOLD_LABEL)) return { merge: false, reason: `it carries ${HOLD_LABEL}` };
  if (pull.review !== "success") {
    return { merge: false, reason: `${REVIEW_STATUS} is ${pull.review ?? "not there yet"} on its current head` };
  }

  if (updatesDependencies(pull) && !pull.labels.includes(REVIEWED_LABEL)) {
    return { merge: false, reason: `it updates dependencies and waits for the ${REVIEWED_LABEL} label` };
  }

  const sensitive = sensitiveFiles(pull.files);
  if (sensitive.length > 0 && !pull.labels.includes(REVIEWED_LABEL)) {
    const reason = `it touches money, personal data, the merge rule, a workflow or how the shared parts look (${sensitive.join(", ")}) and waits for the ${REVIEWED_LABEL} label`;
    return { merge: false, reason };
  }

  if (run.headSha !== pull.headSha) return { merge: false, reason: "the run was on an older head" };
  const suite = run.jobs.find((job) => job.name === FULL_SUITE_JOB);
  if (suite?.conclusion !== "success") return { merge: false, reason: "the run did not pass the full suite" };
  return { merge: true };
}
