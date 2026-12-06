# PostHog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record how people use maneman.in and the client app in PostHog, under a pseudonymous key tied to our records
(PR 1); bring PostHog cohorts into the console (PR 2) and let Growth message them with consent (PR 3).

**Architecture:** posthog-js, bundled from npm, loads after the page draws as its own chunk behind a small facade in
`packages/web-kit`, and sends through a forwarder on mm-api (`/api/usage/*`, served on both hosts), so no host is
added to any policy. The API hands out the warehouse's HMAC client key only where a WhatsApp code proved the number or
a client is signed in, and keeps it in `usage_keys`. Server milestones go through an outbox shaped like `conversions`,
sent every 5 minutes through `vendorFetch`; a nightly pass sends changed facts, and a forget pass deletes people from
PostHog after an erasure or a switch-off.

**Tech Stack:** posthog-js (exact pin), Astro + Preact islands (site), React 19 + Vite (app), Hono +
@hono/zod-openapi on Cloudflare Workers, D1, Vitest (node, dom, worker projects), Playwright.

**Spec:** docs/posthog/DESIGN.md (approved 6 December 2026, with the owner's one-project ruling written in).

## Global Constraints

- One PostHog project: production "Default project", ID `384810`, EU, free plan, token
  `phc_t573Jn6kWt9jKXEGVgwzWSSvG4j4EU2LnEbyfLVHn8ZY`, in production config only. No card, no staging project, no billing
  steps.
- **Nothing leaves local or staging.** Both load the library with the placeholder token `phc_not_sent` so the real
  code runs and is tested there; `POSTHOG_PROVIDER` is `"stub"` locally and on staging (the forwarder answers and
  sends nothing on) and `"posthog"` in production. Staging has no `POSTHOG_API_KEY`.
- Free plan hard limits: 1,000,000 events and 5,000 recordings a month; PostHog drops what comes after. Recordings are
  sampled at a rate in config; autocapture limited as design 5.2.
- Never in PostHog: a name, number, address, pincode, photo, invite code or stop token: not in an event, a property,
  a page address or a recording.
- The key is `clientKeys(secret, [personId])` (HMAC-SHA-256, 32 hex). Given out only by `/api/tryon/claim`,
  `/api/consultation` and `/api/r/{code}/consultation` with a valid `number_code_id`, and `/api/me`. Never `/api/lead`
  or `/api/waitlist`. `/api/lead/served` is wired by whichever of this branch and `feat/book-pincode-first` merges
  second.
- No key for `people.test_record = 1`, `people.erased_at` set, or usage measurement turned off; no server events for
  those, nor for `person_attribution.sharing_stopped_at` set.
- No CSP host, no `SCRIPT_ORIGINS` entry, no Trusted Types policy change, no `style-src` change. If the library needs
  one: STOP, bring the narrowest change to the owner (design 6).
- Budgets do not move: site home page 60 KB gz of our own script (`e2e/launch.e2e.ts`); the PostHog chunk its own limit
  (measured + 10%); app 200 KB first load and 260 KB precache (`scripts/lib/spa-build.ts`), the chunk left out of the
  service worker's precache (ADR 0284 gains a line); `node scripts/ci/lighthouse.ts` budgets pass.
- Library: `persistence: "localStorage"` (no cookies), `person_profiles: "identified_only"`, autocapture of clicks,
  rage clicks and dead clicks with `mask_all_text` and `mask_all_element_attributes`; network, console, performance,
  exceptions and surveys off.
- Recordings: the app masks all text and every input and blanks every image; the site masks every input and blanks
  visitor photos and any element carrying `ph-no-capture`; on `/r/…` the referrer's first name is blanked.
- Site: PostHog starts unless `mm-ad-consent` is `"denied"`; a Decline calls `opt_out_capturing` at once; never on
  `/stop`.
- App: a Profile › Privacy line, on unless turned off, kept in its own append-only table (not a consent purpose).
  Off stops capture, server events and the key everywhere, and deletes what PostHog holds.
- Outbox: cron every 5 minutes, `vendorFetch` vendor `"posthog"`, retry waits `[1, 5, 30, 120, 720]` minutes; nothing
  sent inside a booking's or a webhook's own request.
- The technician app and the console are never measured.
- Owner approval before commit, asked without blocking (go on with the next task meanwhile): the privacy policy and
  `LEGAL_VERSIONS.privacy` 1.01 → 1.02; the app's privacy line; the actions' plain names.
- Work only in `git worktree add "../wt-posthog" -b feat/posthog-pr1 origin/main`. Never touch
  `feat/book-pincode-first` or the main checkout's uncommitted files.
- Every e2e or Lighthouse command runs with these exported, and Playwright's outputDir inside the worktree:
  `MM_API_PORT=28787 MM_INSPECTOR_PORT=29230 MM_SITE_PORT=24321 MM_APP_PORT=24322 MM_OPS_PORT=24323 MM_TECH_PORT=24324`.
- Numbers: migrations 0254–0256 as written below (0253 is claimed by the try-on shared work), ADR 0364 (0362 and 0363
  are claimed elsewhere). Check again with `ls migrations docs/decisions` and the other worktrees at write time and
  shift if taken.
- Checks: one test `npx vitest run <path>`; after a migration `npm run db:local`; after a route schema change
  `npm run openapi`, then rebuild before e2e; after `visit-upkeep.ts` changes `npm run gen`; new e2e with
  `--repeat-each=4 --workers=4 --fully-parallel`; after any scripted edit `npx prettier --check` and `npx eslint` on the
  changed files; before review `npm run verify`, `npx vitest run test/node/architecture`, `npx knip --no-progress`.
- A new table naming a person needs: `src/policy/personal-data.ts` entry (and its pin in `eslint.config.ts`),
  `EXPORT_QUERIES` (`src/domain/privacy/data-export.ts`) with labels in `src/config/my-data.ts`,
  `scripts/lib/schema-purposes.ts`, `scripts/lib/restore-groups.ts`, `test/worker/platform/restore-fixtures.ts`, HISTORY
  in `test/worker/jobs/cron-reads.test.ts` if the cron reads it, `docs/start-here.md`, and `npm run schema`.
- Commits: conventional, imperative, under 72 chars, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  Comments carry no audit IDs, dates or "the owner said", and stay legible to a junior.
- Before the push: screenshots of every changed screen at 360 and 390 px (the app's also at 130% text); `ui-guard`,
  `security-reviewer` and `reviewer` in parallel per `.claude/rules/review-before-push.md`, verdicts recorded with
  `node .claude/hooks/review-gate.mjs record`; production only on the owner's go for that release.

## Review Focus

1. The invite code or stop token reaching PostHog through `$referrer`, `$initial_referrer`, `$set_once` or the
   recording's meta `href` after `/r/CODE` → `/book`, not only `$current_url`. Pinned in Task 2 (unit) and Task 8
   (e2e).
2. The app opened from a sign-in link whose hash carries the number: PostHog must start only after `takeLinkedLogin`
   has cleared it. Pinned in Task 7.
3. A session ending other than by the Sign out button (a 401, signed out elsewhere, `useSessionEnd`): without a reset,
   the next person on that phone joins the last one's PostHog person. Pinned in Task 7.
4. The forwarder or the chunk blocked (ad blocker, 2G): booking and try-on still finish, nothing reaches
   `/api/client-errors`, the queue stays at 50 or fewer. Pinned in Tasks 2 and 5.
5. A Decline in one site tab while another stays open: the other keeps recording. Pinned in Task 5 (a `storage`
   listener).

---

## File Structure

| Path                                                                                                                                                                                                        | Responsibility                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `packages/web-kit/usage.ts` (new)                                                                                                                                                                           | Facade: start after the page draws, queue until the chunk loads, identify, capture, stop, resume, forget; `NOT_RECORDED` |
| `packages/web-kit/usage-library.ts` (new)                                                                                                                                                                   | The lazily loaded chunk: the posthog-js build from SPIKE.md, its options, `before_send` cleaning                         |
| `packages/web-kit/usage-address.ts` (new)                                                                                                                                                                   | `CAMPAIGN_TAGS`, `usageAddress`, `cleanUsageEvent`: every address and URL property made safe                             |
| `packages/web-kit/usage-ids.ts` (new)                                                                                                                                                                       | `USAGE_PROJECTS` per environment (token, recording rate)                                                                 |
| `packages/web-kit/usage-chunk.ts` (new)                                                                                                                                                                     | Chunk name and its gz budget, read by the build, `pwa.ts` and e2e                                                        |
| `packages/web-kit/pwa.ts`, `scripts/lib/spa-build.ts`                                                                                                                                                       | Chunk out of the precache and the 260 KB count; its own budget                                                           |
| `site/src/lib/usage.ts` (new)                                                                                                                                                                               | Site event types, `usage`, `startSiteUsage`, `provedVisitor`, the key check before start                                 |
| `site/src/lib/analytics.ts`, `site/src/layouts/Site.astro`                                                                                                                                                  | `track` also tells PostHog; a Decline stops it; start on every page                                                      |
| `site/src/islands/invite/history.ts`, `site/src/components/home/Hero.astro`                                                                                                                                 | Booking steps and hero film events                                                                                       |
| `site/src/islands/tryon/{Picture,Looks}.tsx`, `site/src/islands/invite/{Landing,PincodePanel}.tsx`                                                                                                          | `NOT_RECORDED` on visitor photos and echoes                                                                              |
| `site/src/islands/tryon/useGate.ts`, `site/src/islands/invite/Consultation.tsx`                                                                                                                             | Identify with the key a proved number brings                                                                             |
| `apps/app/src/lib/usage.ts` (new)                                                                                                                                                                           | App event types, `usage`, `startAppUsage`, `nextUsage`, `useUsage`                                                       |
| `apps/app/src/{main.tsx,App.tsx}` and the action call sites                                                                                                                                                 | Start after the link is cleared, follow the session, named actions                                                       |
| `apps/app/src/profile/ConsentList.tsx`, `apps/app/src/content/profile.ts`                                                                                                                                   | The privacy line                                                                                                         |
| `src/config/usage.ts` (new)                                                                                                                                                                                 | PostHog hosts, project ID, forwarded paths, largest body                                                                 |
| `src/config/usage-settings.ts` (new), `src/config/settings.ts`                                                                                                                                              | Worker settings: token, project, API key; client-key secret read for PostHog too                                         |
| `src/config/environments.ts`, `wrangler.jsonc`, `.dev.vars.example`, `src/worker-configuration.d.ts`                                                                                                        | `POSTHOG_PROVIDER`, `POSTHOG_API_KEY`, the forwarder's rate limit binding                                                |
| `src/routes/public/usage-forward.ts` (new), `src/app.ts`                                                                                                                                                    | The forwarder and the key check, on the public and client surfaces                                                       |
| `migrations/0255_usage_choices.sql`, `src/domain/analytics/usage-choice.ts`, `src/routes/client/usage-choice.ts` (new)                                                                                      | The app switch: its table, its reads, its route                                                                          |
| `migrations/0256_usage_keys.sql`, `src/domain/analytics/usage-key.ts` (new)                                                                                                                                 | Key per person, kept for the way back; given or withheld                                                                 |
| `src/routes/public/{tryon-claim,forms,consultations,referral-landing}.ts`, `src/domain/booking/public-consultation.ts`, `src/routes/client/me.ts`, `src/routes/schemas/me.ts`                               | `person_key` in their answers                                                                                            |
| `migrations/0257_usage_events.sql`, `src/config/usage-events.ts`, `src/domain/attribution/usage-events.ts` (new)                                                                                            | The milestone outbox and its upkeep                                                                                      |
| `src/domain/visits/visit-upkeep.ts`, `src/domain/money/{payments,upi-payments}.ts`, `src/domain/care/app-reports.ts`, `src/domain/no-shows/no-show-disputes.ts`, `src/domain/privacy/erasure-statements.ts` | Upkeep beside the writes; erasure removes rows                                                                           |
| `src/providers/posthog/{index,posthog,stub}.ts` (new), `src/providers/vendor-fetch.ts`                                                                                                                      | The vendor: batch capture, forget                                                                                        |
| `src/domain/analytics/{usage-sends,usage-facts,usage-forget}.ts` (new)                                                                                                                                      | Sender, nightly facts, deletions                                                                                         |
| `src/scheduled/usage.ts` (new), `src/scheduled/cron.ts`                                                                                                                                                     | Three cron jobs and the `"usage"` need                                                                                   |
| `src/config/usage-actions.ts`, `scripts/ops/usage-actions.ts` (new)                                                                                                                                         | The named actions and the script that writes them into project 384810                                                    |
| `site/src/content/site/privacy-policy.ts`, `src/config/legal-versions.ts`                                                                                                                                   | Privacy 1.02                                                                                                             |
| `docs/decisions/0364-posthog.md`, `docs/decisions/0284-…md`, `docs/{tracking,site,provisioning,go-live,env-files,open-points}.md`, `docs/posthog/{DESIGN,SPIKE}.md`                                         | Decision record and docs                                                                                                 |
| `e2e/support.ts`, `e2e/launch.e2e.ts`, `e2e/usage.e2e.ts`, `e2e/usage-recordings.e2e.ts`, `e2e/app/usage.e2e.ts`, `e2e/app/usage-recordings.e2e.ts`                                                         | Interception helper, budget split, event and masking e2e                                                                 |

## PR 1 (branch `feat/posthog-pr1`)

### Task 1: Spike: bundle, Trusted Types, recording payloads (gates the rest of PR 1)

**Files:** Create `docs/posthog/SPIKE.md`. Copy `docs/posthog/DESIGN.md` and `docs/posthog/PLAN.md` from the main
checkout (both already carry the owner's rulings). Throwaway, never committed: `site/src/pages/usage-probe.astro`,
`e2e/usage-probe.e2e.ts`.

**Interfaces:** Produces SPIKE.md sections later tasks read: builds (file, raw, gz) and the one chosen; the built
chunk's gz and `USAGE_CHUNK_BUDGET_BYTES` (gz × 1.1, rounded up to a KB); the requests the library makes (method +
path) → `USAGE_PATHS`; the remote-config answer that starts recording (the stub's fixture); compression, and whether
`before_send` sees `$snapshot` and its type-4 meta `href`; PostHogConfig option names in the pinned version; PostHog's
API (batch capture URL and body, person deletion with events and recordings by distinct_id, project settings fields);
the recording rate.

- [ ] **Step 1: Set up.**
      `git fetch origin && git worktree add "../wt-posthog" -b feat/posthog-pr1 origin/main && cd ../wt-posthog && npm ci`;
      `cp ../Web/docs/posthog/{DESIGN,PLAN}.md docs/posthog/`; `npm install --save-exact posthog-js@latest`.
- [ ] **Step 2: Write the probe test** `e2e/usage-probe.e2e.ts`. It routes `**/api/usage/**`, answers config calls with
      a fixture built from the library's own types (never fetched from PostHog), and decodes each body (gzip when
      `compression=gzip-js`, else base64 or plain):

```ts
expect(violations).toEqual([]); // securitypolicyviolation events on the page
expect(cspReports).toEqual([]); // POSTs to /api/csp-reports
expect(foreign).toEqual([]); // any request whose origin is not the page's
expect(snapshots.length).toBeGreaterThan(0); // $snapshot events reached /api/usage
expect(decoded).toContain("probe-visible-copy"); // decoding finds plain page text
expect(decoded).not.toContain("9810000000"); // typed into an input: masked
expect(decoded).not.toContain("PROBECODE"); // opened as /usage-probe?x#PROBECODE, cleaned by before_send
```

- [ ] **Step 3: Run it to see it fail.**
      `npm run build:site -- --env local && npx playwright test --project=390 e2e/usage-probe.e2e.ts` → fails, `/usage-probe`
      is a 404.
- [ ] **Step 4: Probe and measure.** List `node_modules/posthog-js/dist` and its package.json for every entry that
      carries the recorder and loads nothing at run time (`module.full.no-external.js`, or core no-external plus a
      recorder entry); gz each
      (`node -e "const z=require('zlib'),f=require('fs');for(const p of process.argv.slice(1))console.log(p,z.gzipSync(f.readFileSync(p)).length)" <files>`);
      write `usage-probe.astro` importing the smallest candidate with Task 2's options; rebuild.
- [ ] **Step 5: Run it to see it pass, or STOP.** Same command, green; probe the app too (same import in a scratch
      `apps/app` route, service worker active). STOP on any CSP, Trusted Types or `style-src` violation, any request to
      another host, or `before_send` unable to clean `$snapshot`: write the narrowest change into SPIKE.md, bring it to
      the owner, build nothing further.
- [ ] **Step 6: Read PostHog's API reference** (docs only, no call) and record the batch capture, person deletion and
      project settings requests in SPIKE.md.
- [ ] **Step 7: Set the recording rate.** From GA4's production sessions over the last 30 days: the largest tenth ≤
      2,500 ÷ monthly sessions, capped at 1.0. If GA4 cannot be read, 0.5, and say so.
- [ ] **Step 8: Delete the probe files and commit the docs** (package.json and the lockfile wait for Task 2).
      `git add docs/posthog && git commit -m "docs: PostHog design, plan and spike"`

### Task 2: The shared browser module

**Files:** Create `packages/web-kit/{usage,usage-library,usage-address,usage-ids,usage-chunk}.ts`. Modify
`packages/web-kit/package.json` (exports `./usage`, `./usage-address`, `./usage-ids`, `./usage-chunk`), `package.json`
and `package-lock.json` (posthog-js, exact), `site/src/lib/analytics.ts:74` (import `CAMPAIGN_TAGS` instead of its
own). Test: `test/node/packages/web-kit-usage-address.test.ts`, `test/dom/web-kit-usage.test.ts`.

**Interfaces:** Produces:

- `usageAddress(address: string, ownOrigin: string): string`
- `cleanUsageEvent<E extends { properties: Record<string, unknown> }>(event: E, ownOrigin: string): E`
- `UsageProject { token: string; recordingRate: number }`,
  `USAGE_PROJECTS: Record<"local" | "staging" | "production", UsageProject>`: local and staging
  `{ token: "phc_not_sent", recordingRate: 1 }`, production the project token with the rate from SPIKE.md
- `USAGE_CHUNK_NAME = "usage-library"`, `USAGE_CHUNK_BUDGET_BYTES`
- `UsageStart { project: UsageProject; maskAllText: boolean }`,
  `UsageProperties = Readonly<Record<string, string | number | boolean | null>>`
- `startUsage(start: UsageStart): void`, `captureUsage(name: string, properties?: UsageProperties): void`,
  `identifyUsage(key: string): void`, `stopUsage(): void`, `resumeUsage(): void`, `forgetUsage(): void`,
  `NOT_RECORDED = "ph-no-capture"`
- `libraryOptions(start: UsageStart, ownOrigin: string)`, `startLibrary(start: UsageStart): UsageLibrary`

- [ ] **Step 1: Write the failing tests.**

```ts
it.each([
  ["https://maneman.in/r/AB12CD?utm_source=wa&name=Ravi#t", "https://maneman.in/r/?utm_source=wa"],
  ["https://maneman.in/stop#t0ken", "https://maneman.in/stop"],
  ["https://maneman.in/book?pincode=122002&gclid=x", "https://maneman.in/book?gclid=x"],
  ["https://app.maneman.in/visits/0190f000-0000-7000-8000-000000000001", "https://app.maneman.in/visits/:id"],
  ["https://app.maneman.in/visits/issues/MM-ISS-0042", "https://app.maneman.in/visits/issues/:id"],
  ["https://www.google.com/search?q=ravi+9810000000", "https://www.google.com"],
  ["/r/AB12CD", "/r/"],
])("%s is told as %s", (given, told) => expect(usageAddress(given, "https://maneman.in")).toBe(told));

it("cleans every address an event carries, the recording's included", () => {
  const event = {
    event: "$snapshot",
    properties: {
      $current_url: "https://maneman.in/r/AB12CD",
      $referrer: "https://maneman.in/r/AB12CD",
      $set_once: { $initial_referrer: "https://maneman.in/r/AB12CD#x" },
      $snapshot_data: [{ type: 4, data: { href: "https://maneman.in/r/AB12CD" } }],
    },
  };
  expect(JSON.stringify(cleanUsageEvent(event, "https://maneman.in"))).not.toContain("AB12CD");
});
```

The DOM test mocks `./usage-library.ts` with `vi.mock` and asserts: calls made before the chunk loads replay in order;
the 51st queued call is dropped; a rejected `import()` throws nothing and raises no `unhandledrejection` (Review Focus
4); `stopUsage()` before the chunk loads makes `startLibrary` start opted out; `libraryOptions(app)` masks text `"*"`
and blocks `img, video, canvas, picture`; `libraryOptions(site)` masks inputs only; both set
`persistence: "localStorage"`, `person_profiles: "identified_only"`, `api_host` = `${origin}/api/usage`,
console/network/performance/surveys off, and `before_send`.

- [ ] **Step 2: Run them to see them fail.**
      `npx vitest run test/node/packages/web-kit-usage-address.test.ts test/dom/web-kit-usage.test.ts` → modules not found.
- [ ] **Step 3: Implement.** `usageAddress` keeps our hosts' paths, drops the fragment, keeps only `CAMPAIGN_TAGS` in
      the query, makes `/r/<x>` into `/r/`, replaces UUID and `MM-ISS-` segments with `:id`; another host keeps only its
      origin. `cleanUsageEvent` applies it to every string in `properties`, `$set`, `$set_once` that parses as a URL or
      starts with `/`, and to `data.href` of type-4 snapshot entries. `startUsage` waits for `load`, then
      `requestIdleCallback` (3 s timeout, `setTimeout` fallback), then `import("./usage-library.ts")`; recording only
      when `Math.random() < recordingRate`, decided once per tab session.
- [ ] **Step 4: Run them to see them pass.** Same command, then `npx vitest run test/dom/site-analytics-consent.test.ts`.
- [ ] **Step 5: Commit.**
      `git add packages/web-kit package.json package-lock.json site/src/lib/analytics.ts test && git commit -m "feat(web-kit): PostHog behind a lazy usage module"`

### Task 3: The forwarder and the provider switch

**Files:** Create `src/config/usage.ts`, `src/routes/public/usage-forward.ts`. Modify `src/config/environments.ts:121-157`
(`POSTHOG_PROVIDER: ["posthog", "stub", "none"]`), `wrangler.jsonc` (local and staging `"stub"`, production
`"posthog"`; a Workers rate limiting binding `USAGE_FORWARD_LIMIT` in every environment), `src/app.ts` (register in the
`public` and `client` lists), `test/worker/platform/every-route-guarded.test.ts:18` (the routes in `OPEN.client`),
`docs/openapi*.json` and the `api-schema.ts` files via `npm run openapi`. Test: `test/worker/site/usage-forward.test.ts`.

**Interfaces:** Consumes `USAGE_PATHS` and the fixture from SPIKE.md. Produces `POSTHOG_INGEST = "https://eu.i.posthog.com"`,
`POSTHOG_API = "https://eu.posthog.com"`, `POSTHOG_PROJECT_ID = 384810`,
`USAGE_PATHS: readonly { method: "get" | "post"; path: string }[]`, `USAGE_MOST_BYTES = 1_048_576` (or the spike's
larger figure), `registerUsageForward(app: App): void` (one `createRoute` per `USAGE_PATHS` entry).

- [ ] **Step 1: Write the failing test.**

```ts
it("forwards to PostHog's EU host with the visitor's address and no cookie", async () => {
  const answer = await request(app, "POST", "/api/usage/e/?compression=gzip-js", {
    body: gz,
    headers: { Cookie: "mm_session=x", "CF-Connecting-IP": "203.0.113.9", Origin: ORIGIN },
  });
  expect(sent.url).toBe("https://eu.i.posthog.com/e/?compression=gzip-js");
  expect(sent.headers.get("cookie")).toBeNull();
  expect(sent.headers.get("x-forwarded-for")).toBe("203.0.113.9");
  expect(answer.headers.get("set-cookie")).toBeNull();
});
it.each(["/api/usage/static/recorder.js", "/api/usage/api/projects/384810/persons/"])("refuses %s", ...); // 404
it("forwards nothing where PostHog is the stub, and answers the recording config", ...); // fetch not called
it("refuses a body over 1 MiB", ...); // 400, fields ["body"]
it("takes the app's posts with no session", ...); // client surface, 200
it("answers 429 once the rate limit binding refuses an address, and writes nothing to D1", ...);
```

- [ ] **Step 2: Run it to see it fail.** `npx vitest run test/worker/site/usage-forward.test.ts` → 404 on every path.
- [ ] **Step 3: Implement `registerUsageForward`.** In `"posthog"` mode it calls `deps.fetch` with
      `AbortSignal.timeout(10_000)`, passing method, query, body and content type/encoding only, adds `X-Forwarded-For`,
      and answers PostHog's status and body without `Set-Cookie`. The binding keys on the hashed address. A failure
      answers `refuse(c, "unavailable")` with one `usage_forward_failed` warn line holding no URL. It does not use
      `vendorFetch` (one `vendor_call` line per recording batch is too many); the module comment says so. `"stub"`
      answers the fixture or `{ status: 1 }`; `"none"` a 404.
- [ ] **Step 4: Run it to see it pass.** Same command, then
      `npx vitest run test/worker/platform/every-route-guarded.test.ts` and `npm run check:config`.
- [ ] **Step 5: Commit.**
      `git add src wrangler.jsonc docs/openapi*.json site/src/lib/api-schema.ts apps/*/src/api-schema.ts test/worker && git commit -m "feat(api): forward PostHog's calls through our own hosts"`

### Task 4: The app's usage measurement switch

**Files:** Create `migrations/0255_usage_choices.sql` (`usage_choices(id PK, person_id REFERENCES people(id), measured
INTEGER NOT NULL CHECK (measured IN (0,1)), source TEXT NOT NULL, created_at TEXT NOT NULL)`, an index on
`(person_id, created_at)`, append-only triggers as on `consents`), `src/domain/analytics/usage-choice.ts`,
`src/routes/client/usage-choice.ts`. Modify `src/routes/client/me.ts` and `src/routes/schemas/me.ts` (`usage_measured`),
`apps/app/src/content/profile.ts` (name, note, off line), `apps/app/src/profile/ConsentList.tsx:43` (its own group
below the consents), `apps/ops/src/content/clients.ts` (label on the client's privacy tab), the new-table
registrations, `npm run openapi && npm run schema`. Test: `test/worker/app/usage-choice.test.ts`.

**Interfaces:** Produces `PUT /api/me/usage-measurement` `{ measured: boolean }` → 200 `{ measured }`;
`usageMeasuredSql(personColumn: string): string` (0 only when the latest `usage_choices` row says 0);
`usageMeasured(db: D1Database, personId: string): Promise<boolean>`.

- [ ] **Step 1: Write the failing test.**

```ts
it("reads usage measurement as on until the client turns it off", async () => {
  expect((await get("/api/me")).body.usage_measured).toBe(true);
  expect((await put("/api/me/usage-measurement", { measured: false })).status).toBe(200);
  expect(await usageMeasured(env.DB, client.id)).toBe(false);
  expect((await get("/api/me")).body.usage_measured).toBe(false);
});
it("keeps every change, never overwriting one", ...); // two rows after off then on
```

- [ ] **Step 2: Run it to see it fail.** `npx vitest run test/worker/app/usage-choice.test.ts` → 404.
- [ ] **Step 3: Write the migration and the code.** Then `npm run db:local && npm run check:migrations`.
- [ ] **Step 4: Owner approval.** Send the line's name, note and off line (for example "Help us improve the app":
      "Counts which screens you use and records visits with everything you type hidden."). Go on to Task 5; write in the
      approved words when they come back.
- [ ] **Step 5: Run it to see it pass.**
      `npx vitest run test/worker/app/usage-choice.test.ts test/worker/privacy test/node/apps/app/app-content.test.ts`.
- [ ] **Step 6: Commit** (after the owner's yes).
      `git add migrations/0255_usage_choices.sql src apps scripts docs test eslint.config.ts && git commit -m "feat(app): a switch for usage measurement, on unless turned off"`

### Task 5: The site measured

**Files:** Create `site/src/lib/usage.ts`, `e2e/usage.e2e.ts`. Modify `site/src/lib/analytics.ts` (export `CONSENT_KEY`;
`answerConsent("denied")` → `stopUsage()`; `track` → `usage(usageOf(event))`), `site/src/layouts/Site.astro:137`
(`startSiteUsage()` after `startAnalytics()`), `site/src/islands/invite/history.ts` (`pushStep` sends `booking_step`),
`site/src/components/home/Hero.astro` (`hero_film_watched` once, at the film's first `ended`), `NOT_RECORDED` on the
photo and look elements in `site/src/islands/tryon/{Picture,Looks}.tsx`, the referrer's name and photo in
`site/src/islands/invite/Landing.tsx` and the area echo in `site/src/islands/invite/PincodePanel.tsx`, `e2e/support.ts:242`
(`usageTraffic(page)`, `expectNothingPersonalSent(traffic, personal)`), `e2e/launch.e2e.ts:11-28` (the chunk out of the
60 KB, its own limit). Test: `test/dom/site-usage.test.ts`, `test/node/site/site-usage-types.test.ts`.

**Interfaces:** Consumes Task 2. Produces `startSiteUsage(): void`, `usage(event: SiteUsageEvent): void`,

```ts
export type SiteUsageEvent =
  | { readonly name: "try_on_started" | "try_on_gate_shown" | "try_on_claimed" | "tryon_complete" }
  | { readonly name: "try_on_failed"; readonly failure_code: TryOnFailureCode }
  | { readonly name: "generate_lead" | "waitlist_submitted"; readonly page: BookingPage }
  | {
      readonly name: "booking_confirmed";
      readonly page: BookingPage;
      readonly state: "booked" | "requested";
      readonly window: BookingWindow;
    }
  | {
      readonly name: "booking_step";
      readonly page: BookingPage;
      readonly step: "form" | "address" | "done";
      readonly served: boolean;
    }
  | { readonly name: "whatsapp_click" | "call_click" | "hero_film_watched" };
```

- [ ] **Step 1: Write the failing tests.** Type pin:
      `expectTypeOf<Exclude<KeysOf<SiteUsageEvent>, "name" | "page" | "state" | "window" | "step" | "served" | "failure_code">>().toEqualTypeOf<never>()`.
      DOM: `startSiteUsage` on `/stop` or after `"denied"` never calls `startUsage`; a `storage` event setting
      `CONSENT_KEY` to `"denied"` calls `stopUsage` (Review Focus 5); `track({ name: "booking_confirmed", area: "Sector 56", … })`
      reaches `captureUsage` without `area`. e2e:

```ts
test("each step of /book reaches PostHog with nothing personal", ...); // generate_lead, booking_step form served, address, booking_confirmed
test("a Decline stops capture at once and on the next page", ...); // 0 /api/usage requests after the click and on /try
test("a Decline in one tab stops another", ...);
test("booking finishes with PostHog blocked", ...); // route.abort on **/api/usage/** and the chunk; no POST /api/client-errors
test("/stop never loads the usage chunk", ...);
```

Budget: in `launch.e2e.ts` the chunk (`url.includes(USAGE_CHUNK_NAME)`) is left out of the 60 KB total and asserted
`≤ USAGE_CHUNK_BUDGET_BYTES`.

- [ ] **Step 2: Run them to see them fail.**
      `npx vitest run test/dom/site-usage.test.ts && npm run build:site -- --env local && npx playwright test --project=390 e2e/usage.e2e.ts e2e/launch.e2e.ts`
      → no events; launch counts the chunk.
- [ ] **Step 3: Implement** `site/src/lib/usage.ts`: the types, `usage`, `startSiteUsage` (`USAGE_PROJECTS[ENVIRONMENT]`,
      `maskAllText: false`, the storage listener) and a private `usageOf`.
- [ ] **Step 4: Run them to see them pass.** Same with `--repeat-each=4 --workers=4 --fully-parallel`; then
      `npm run build:app -- --env local && npm run build:tech -- --env local && node scripts/ci/lighthouse.ts`, every
      budget holding.
- [ ] **Step 5: Commit.** `git add site e2e test && git commit -m "feat(site): PostHog after the page draws, following the cookie bar"`

### Task 6: Keys where the number is proved, and checked before reuse

**Files:** Create `migrations/0256_usage_keys.sql`, `src/domain/analytics/usage-key.ts`,
`test/worker/analytics/usage-key.test.ts`. Modify `src/config/settings.ts:414-420` (read `ANALYTICS_CLIENT_KEY` when
`ANALYTICS_PROVIDER` is `"supabase"` or `POSTHOG_PROVIDER` is `"posthog"`; the stub key when either is `"stub"`),
`src/routes/public/tryon-claim.ts:62-66` (`ClaimResponse` gains `person_key`), `src/domain/booking/public-consultation.ts`
(`Booked` and `NotBooked` gain `personId`), `src/routes/public/forms.ts:52-95` (`person_key` in both bodies), the
response schemas in `consultations.ts` and `referral-landing.ts`, `src/routes/schemas/me.ts`, `src/routes/client/me.ts`,
`src/routes/public/usage-forward.ts` (the key check), `site/src/lib/usage.ts` (`provedVisitor`, the check before start),
`site/src/islands/tryon/useGate.ts:130` and `site/src/islands/invite/Consultation.tsx:74` (`provedVisitor(answer.person_key)`),
the new-table registrations; `npm run openapi && npm run schema`. Test:
`test/worker/site/{tryon-api-claim,consultations-known,public-lead}.test.ts`, `test/worker/app/client-visits-me.test.ts`,
`test/dom/site-usage.test.ts`.

**Interfaces:**

- `usage_keys(person_id TEXT PRIMARY KEY REFERENCES people(id), key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, facts_sent TEXT, facts_sent_at TEXT, forgotten_at TEXT)`
- `keyPeople(db: D1Database, secret: string, personIds: readonly string[], now: Date): Promise<Map<string, string>>`
- `usageKeyFor(db: D1Database, secret: string | null, personId: string, now: Date): Promise<string | null>`
- `keyStillMeasured(db: D1Database, key: string): Promise<boolean>` (false for an unknown, erased, test or switched-off
  person)
- `POST /api/usage/key` `{ key: string }` → 200 `{ measured: boolean }` (public surface, same rate limit binding)
- `provedVisitor(key: string | null): void` (identify and remember the key under `mm-usage-key`, or `stopUsage()` on
  null). On a later page, `startSiteUsage` with a remembered key asks `POST /api/usage/key` before loading the chunk;
  `false`, an error or no answer within 3 s → `forgetUsage()` and the remembered key dropped, so the browser goes on
  anonymous.

- [ ] **Step 1: Write the failing tests.**

```ts
it("hands a client their warehouse key and keeps it for the way back", async () => {
  const key = await usageKeyFor(env.DB, SECRET, client.id, NOW);
  expect(key).toBe((await clientKeys(SECRET, [client.id])).get(client.id));
  expect(await env.DB.prepare("SELECT person_id FROM usage_keys WHERE key = ?1").bind(key).first("person_id")).toBe(client.id);
});
it.each(["a test record", "an erased client", "a client who turned measurement off"])("hands %s no key", ...);
it.each(["an erased client", "a client who turned measurement off", "a key never handed out"])(
  "answers the key check for %s with measured false", ...);
it("answers a claim with the key", ...); // body.person_key matches /^[0-9a-f]{32}$/
it("answers a known number's booking with its key", ...); // state not_booked, person_key set
it("answers /api/lead and /api/waitlist with no key", ...); // expect(body).not.toHaveProperty("person_key")
it("puts the key on Home, and none once turned off", ...); // GET /api/me
```

DOM: a remembered key answered `measured: false` (or no answer in 3 s) calls `forgetUsage` before the chunk loads and
never `identifyUsage`.

- [ ] **Step 2: Run them to see them fail.**
      `npx vitest run test/worker/analytics/usage-key.test.ts test/worker/site test/worker/app/client-visits-me.test.ts`.
- [ ] **Step 3: Implement.** `usageKeyFor`: one read (test_record, erased_at, `usageMeasuredSql`), then `keyPeople`
      (`INSERT … ON CONFLICT DO NOTHING`). Then `npm run db:local && npm run openapi`.
- [ ] **Step 4: Run them to see them pass.** Same, plus
      `npx vitest run test/dom/site-usage.test.ts test/worker/platform test/worker/privacy` and
      `npx tsc -p tsconfig.browser.json --noEmit`.
- [ ] **Step 5: Commit.**
      `git add migrations/0256_usage_keys.sql src site test scripts docs eslint.config.ts && git commit -m "feat(api): the usage key where a number is proved or signed in"`

### Task 7: The app measured

**Files:** Create `apps/app/src/lib/usage.ts`, `test/node/apps/app/app-usage.test.ts`, `e2e/app/usage.e2e.ts`. Modify
`apps/app/src/main.tsx:27` (`startAppUsage()` after `takeLinkedLogin()`), `apps/app/src/App.tsx:159` (`useUsage(…)` from
`session`), `apps/app/src/profile/ConsentList.tsx` (switch off → `stopUsage()`, on → `resumeUsage()`,
`privacy_choice_changed` on every switch), the named actions at the outcome each file already branches on
(`booking/ChangeSheet.tsx` rescheduled and cancelled; `home/FitApprovalPanel.tsx` quote opened, approved, payment
started; `booking/usePay.ts` payment started, made, failed; `issues/RaiseScreen.tsx:51` issue reported;
`refer/share-flow.ts:93` invite shared; `photos/PhotoCompare.tsx` before and after opened; `alerts/AlertsScreen.tsx`
alert opened), `packages/web-kit/pwa.ts:89` (`precacheList` leaves out `USAGE_CHUNK_NAME`), `scripts/lib/spa-build.ts:46-53,141`
(`everyScript` leaves it out; `heldTo(…, "usage chunk", …, USAGE_CHUNK_BUDGET_BYTES)`),
`docs/decisions/0284-the-first-screen-and-the-precache.md` (one line: the analytics chunk is not kept). Test:
`test/node/apps/app/app-pwa.test.ts`.

**Interfaces:** Produces

- `AppUsageEvent = { name: "visit_rescheduled" | "visit_cancelled" | "fit_quote_opened" | "fit_approved" | "payment_started" | "payment_made" | "payment_failed" | "invite_shared" | "issue_reported" | "alert_opened" | "before_after_opened" } | { name: "privacy_choice_changed"; purpose: ConsentPurpose | "usage_measurement"; on: boolean }`
- `usage(event: AppUsageEvent): void`, `startAppUsage(): void`
- `UsageSession = { kind: "in"; key: string | null } | { kind: "out" }`
- `nextUsage(last: UsageSession | null, now: UsageSession): readonly ("identify" | "stop" | "resume" | "forget")[]`,
  `useUsage(now: UsageSession | null): void`

- [ ] **Step 1: Write the failing tests.**

```ts
expect(nextUsage(null, { kind: "in", key: A })).toEqual(["resume", "identify"]);
expect(nextUsage({ kind: "in", key: A }, { kind: "out" })).toEqual(["forget"]); // any end: 401, elsewhere, button
expect(nextUsage({ kind: "in", key: A }, { kind: "in", key: B })).toEqual(["forget", "identify"]);
expect(nextUsage({ kind: "in", key: A }, { kind: "in", key: null })).toEqual(["forget", "stop"]);
expect(precacheList(["assets/usage-library-ab12.js", "assets/index-cd34.js"])).not.toContain(
  "/assets/usage-library-ab12.js",
);
```

The same type pin as Task 5 for `AppUsageEvent`. e2e: "opening the app from a sign-in link sends no number" (Review
Focus 2); "a session ended by the API starts a new person" (stub `/api/me` 401; the next identify's `$anon_distinct_id`
is not A's; Review Focus 3); "each named action reaches PostHog"; "the service worker keeps no usage chunk, and the
chunk loads from the network".

- [ ] **Step 2: Run them to see them fail.**
      `npx vitest run test/node/apps/app/app-usage.test.ts test/node/apps/app/app-pwa.test.ts`.
- [ ] **Step 3: Implement.** `startAppUsage` uses `USAGE_PROJECTS[import.meta.env.MM_ENV]` with `maskAllText: true`;
      `useUsage` keeps the last `UsageSession` in a ref and applies `nextUsage`; App.tsx maps `checking`/`failed` to
      `null` and `in` to `{ kind: "in", key: me.person_key }`.
- [ ] **Step 4: Run them to see them pass.** Same; `npm run build:app -- --env local` prints app JS ≤ 200 KB, precache
      ≤ 260 KB and the usage chunk within its budget;
      `npx playwright test --project=app e2e/app/usage.e2e.ts --repeat-each=4 --workers=4 --fully-parallel`;
      Lighthouse green.
- [ ] **Step 5: Commit.**
      `git add apps packages scripts docs/decisions test e2e && git commit -m "feat(app): PostHog in the client app, kept out of the offline cache"`

### Task 8: Recordings stay masked (enforcement)

**Files:** Create `e2e/usage-recordings.e2e.ts`, `e2e/app/usage-recordings.e2e.ts`. Modify
`site/src/islands/invite/PageParts.tsx` and any other element the run finds echoing what the visitor gave (add
`NOT_RECORDED`).

**Interfaces:** Consumes `usageTraffic`, `expectNothingPersonalSent` (Task 5).

- [ ] **Step 1: Write the failing test.** Site passes with name `"Ravi Testname"`, number `"9810012345"`, address
      `"Flat 12, Tower B, Palm Grove"`, pincode `"122002"`: /book to the confirmation; the try-on through upload, gate
      and look; `/r/<seeded code>` → `/book`. App passes with the seeded fitted client: Home, a visit, Photos, Profile ›
      Address, Privacy, the fit quote.

```ts
await expectNothingPersonalSent(traffic, [NAME, MOBILE, "98100 12345", ADDRESS, PINCODE, inviteCode]);
const exposed = await page
  .locator("img, video, canvas")
  .evaluateAll((all) =>
    all
      .filter((el) => /^blob:|\/api\//.test((el as HTMLImageElement).currentSrc ?? "") && !el.closest(".ph-no-capture"))
      .map((el) => el.outerHTML.slice(0, 80)),
  );
expect(exposed).toEqual([]);
```

- [ ] **Step 2: Run it to see it fail.**
      `npm run build:site -- --env local && npm run build:app -- --env local && npx playwright test --project=390 --project=app e2e/usage-recordings.e2e.ts e2e/app/usage-recordings.e2e.ts`
      → names the leaking element.
- [ ] **Step 3: Add `NOT_RECORDED`** to each element the failures name. Never loosen the test.
- [ ] **Step 4: Run it to see it pass.** Same with `--repeat-each=4 --workers=4 --fully-parallel`.
- [ ] **Step 5: Commit.** `git add site e2e && git commit -m "test(e2e): recordings carry no name, number, address or code"`

### Task 9: The milestone outbox

**Files:** Create `migrations/0257_usage_events.sql`, `src/config/usage-events.ts`, `src/domain/attribution/usage-events.ts`,
`test/worker/analytics/usage-events.test.ts`. Modify `src/domain/visits/visit-upkeep.ts:77`,
`src/domain/money/payments.ts:70` and `recordRefund` (:266), `src/domain/money/upi-payments.ts:99` (spread
`usageEventUpkeep` after `conversionUpkeep`), `src/domain/care/app-reports.ts:157` (`reportProblem` batch) and
`src/domain/no-shows/no-show-disputes.ts:72` (`raiseDispute` batch) (`usageEventRow`),
`src/domain/privacy/erasure-statements.ts` (delete the person's `usage_events`), the new-table registrations;
`npm run gen && npm run schema`.

**Interfaces:**

- `SERVER_USAGE_EVENTS = ["consultation_booked", "consultation_done", "fit_booked", "fit_done", "first_fit_paid", "service_paid", "refunded", "visit_missed", "issue_raised"] as const`
- `usage_events(id PK, event CHECK IN (…), subject_id, person_id REFERENCES people(id), occurred_at, by_link INTEGER, state CHECK IN ('pending','sent','failed','skipped'), tries DEFAULT 0, next_at, error, sent_at, created_at, UNIQUE (event, subject_id))`,
  a partial index on `next_at` WHERE pending, an index on `person_id`
- `usageEventUpkeep(db: D1Database, whose: string, list: string, at: string): D1PreparedStatement[]`
- `usageEventRow(db: D1Database, row: { event: "issue_raised"; subjectId: string; personId: string; at: string }): D1PreparedStatement`

- [ ] **Step 1: Write the failing test.**

```ts
it("records a consultation booked once, beside the booking's write", ...); // two upkeeps → one pending row
it("records the first fit booked and done", ...);
it("records a refund once Razorpay says it was processed", ...); // recordRefund
it("records an issue raised in the app and a no-show disputed", ...);
it("records a missed visit once its no-show is closed", ...);
it.each(["a test record", "an erased client", "a client who stopped sharing", "a client who turned measurement off"])(
  "writes %s's milestones as skipped", ...); // state 'skipped', error names why
```

- [ ] **Step 2: Run it to see it fail.** `npx vitest run test/worker/analytics/usage-events.test.ts`.
- [ ] **Step 3: Implement.** Booked/done/paid rows copy the `conversions` rows the same batch just wrote
      (`consult_booked` → `consultation_booked`, …); `fit_booked`/`fit_done` from the client's first standing or done
      `first_fit`; `visit_missed` from closed `no_show_cases`; `refunded` from `refunds` with status `processed`; `by_link`
      where a `payment_links` row with a `razorpay_link_id` names the payment's visit; the skip rule a SQL CASE over
      test_record, erased_at, sharing_stopped_at and `usageMeasuredSql`. Then `npm run db:local && npm run gen`.
- [ ] **Step 4: Run it to see it pass.** Same, plus `npx vitest run test/worker/attribution test/worker/privacy test/worker/platform`.
- [ ] **Step 5: Commit.**
      `git add migrations/0257_usage_events.sql src scripts docs test eslint.config.ts && git commit -m "feat(api): an outbox for the milestones PostHog hears of"`

### Task 10: Sending milestones, with each client's facts

**Files:** Create `src/providers/posthog/{index,posthog,stub}.ts`, `src/config/usage-settings.ts`,
`src/domain/analytics/usage-sends.ts`, `src/domain/analytics/usage-facts.ts`, `src/scheduled/usage.ts`,
`test/worker/analytics/usage-sends.test.ts`, `test/worker/vendors/posthog.test.ts`. Modify
`src/providers/vendor-fetch.ts:10` (`posthog: "PostHog"`), `src/config/settings.ts` (`usage: readUsageSettings(…)`),
`.dev.vars.example` (`POSTHOG_API_KEY=`, then `npm run types`), `src/domain/attribution/conversion-sends.ts:43` (export
`WAITS_MINUTES`), `src/scheduled/cron.ts` (`Needs` gains `"usage"` when `POSTHOG_PROVIDER !== "none"`; `...USAGE_JOBS`),
`test/worker/jobs/cron-reads.test.ts` (HISTORY).

**Interfaces:**

- `UsageSettings { token: string | null; projectId: number; apiKey: string | null }`
- `UsageEventToSend { uuid; event; distinctId; timestamp; properties: UsageProperties; facts: UsageFacts | null }`
- `UsageSendOutcome = { kind: "sent" } | { kind: "failed"; error: string } | { kind: "held"; error: string }`
- `interface UsagePlatform { send(events: readonly UsageEventToSend[]): Promise<UsageSendOutcome> }`
- `createUsagePlatform(providers, settings: UsageSettings, deps): UsagePlatform | null`
- `UsageFacts { city: string | null; stage: ClientStage; standing: Standing | null; channel: string; package: string | null; whatsapp_launches: boolean; whatsapp_visits: boolean; lead_month: string }`
- `usageFacts(db, personIds: readonly string[], inputs: OpsInputs, now: Date): Promise<Map<string, UsageFacts>>`
- `sendUsageEvents(db, platform: UsagePlatform, run): Promise<void>`
- `USAGE_JOBS`: `{ name: "usage_events", needs: "usage", every: 5, at: 1 }`

- [ ] **Step 1: Write the failing tests.**

```ts
it("sends what is due in one batch, keyed, with the client's facts", async () => {
  expect(sent.batch[0]).toMatchObject({
    event: "consultation_booked",
    distinct_id: keyOf(client.id),
    uuid: row.id,
    properties: { $set: { city: "Gurgaon", stage: "lead", channel: "meta" } },
  });
  expect(JSON.stringify(sent)).not.toMatch(/Ravi Testname|9810012345|Palm Grove|122002/);
});
it("waits 1, then 5 minutes after a failure, and gives up after five tries", ...);
it.each(["became a test record", "was erased", "stopped sharing", "turned measurement off"])("skips one who %s since", ...);
it("skips a milestone recorded more than 7 days after it happened", ...); // why: recorded_late
it("holds every row an hour and tells ops once when PostHog refuses the token", ...);
```

`posthog.test.ts`: one `POST https://eu.i.posthog.com/batch/` through `vendorFetch` with the body SPIKE.md names.

- [ ] **Step 2: Run them to see them fail.** `npx vitest run test/worker/analytics/usage-sends.test.ts test/worker/vendors/posthog.test.ts`.
- [ ] **Step 3: Implement**, mirroring `sendFor` in `conversion-sends.ts:370`: up to 100 rows a run, one batch call
      (`budget.spend(1)`), keys from `keyPeople`, facts from `usageFacts`, the `notFor` reasons. City from `clientCityOf`,
      stage from `stageSql`, standing from `standingOn`, channel from `attributed_channel` (`"direct"` where none), the
      consents from `latestConsentSql`.
- [ ] **Step 4: Run them to see them pass.** Same, plus `npm run check:types && npx vitest run test/worker/jobs`.
- [ ] **Step 5: Commit.** `git add src .dev.vars.example test && git commit -m "feat(api): send milestones and client facts to PostHog"`

### Task 11: The nightly facts pass

**Files:** Modify `src/domain/analytics/usage-facts.ts`, `src/scheduled/usage.ts`
(`{ name: "usage_facts", needs: "usage", every: 60, at: 23, slot: { hour: 4 } }`). Test:
`test/worker/analytics/usage-facts.test.ts`.

**Interfaces:** Produces `sendChangedFacts(db, platform: UsagePlatform, run): Promise<number>`: a `$set` event for each
keyed, measured, unforgotten person whose facts JSON differs from `usage_keys.facts_sent`, then `facts_sent` and
`facts_sent_at` written.

- [ ] **Step 1: Write the failing test.**

```ts
it("tells PostHog of a client whose stage changed overnight, and of no one else", async () => {
  expect(await sendChangedFacts(env.DB, platform, run)).toBe(1);
  expect(sent.batch[0]).toMatchObject({ event: "$set", distinct_id: keyOf(fitted.id), properties: { $set: { stage: "fitted" } } });
  expect(await sendChangedFacts(env.DB, platform, run)).toBe(0);
});
it.each(["a test record", "an erased client", "a client who turned measurement off"])("never tells it of %s", ...);
```

- [ ] **Step 2: Run it to see it fail.** `npx vitest run test/worker/analytics/usage-facts.test.ts`.
- [ ] **Step 3: Implement `sendChangedFacts`**: batches of 100, one budget call each, stopping when the budget is spent.
- [ ] **Step 4: Run it to see it pass.** Same, plus `npx vitest run test/worker/jobs`.
- [ ] **Step 5: Commit.** `git add src test && git commit -m "feat(api): a nightly pass of the facts that changed"`

### Task 12: Forgetting: erasure and the switch turned off

**Files:** Create `src/domain/analytics/usage-forget.ts`, `test/worker/analytics/usage-forget.test.ts`. Modify
`src/providers/posthog/{index,posthog,stub}.ts` (`forget`), `src/scheduled/usage.ts`
(`{ name: "usage_forget", needs: "usage", every: 15, at: 7 }`), `src/config/alert-words.ts` (`usage_forget_held`).

**Interfaces:** `UsagePlatform.forget(key: string): Promise<UsageSendOutcome>` (SPIKE.md's request: person, events and
recordings; `held` when `apiKey` is null). `forgetUsagePeople(db, platform, run): Promise<number>`: keyed people who
are erased (their `usage_keys` row deleted once PostHog confirms) or whose latest `usage_choices` row turned measurement
off after `forgotten_at` (`forgotten_at` set).

- [ ] **Step 1: Write the failing test.**

```ts
it("deletes an erased client from PostHog and lets their key go", ...); // forget(key) called; row gone
it("deletes a client who turned measurement off, and again after a later off", ...);
it("holds and tells ops once while the Worker has no PostHog key", ...); // alertOnce usage_forget_held
it("never holds up an erasure", ...); // erasePerson succeeds with forget throwing
```

- [ ] **Step 2: Run it to see it fail.** `npx vitest run test/worker/analytics/usage-forget.test.ts`.
- [ ] **Step 3: Implement `forgetUsagePeople`**: at most 20 a run, one budget call each.
- [ ] **Step 4: Run it to see it pass.** Same, plus `npx vitest run test/worker/privacy test/worker/jobs`.
- [ ] **Step 5: Commit.** `git add src test && git commit -m "feat(api): delete from PostHog after an erasure or a switch-off"`

### Task 13: The named actions and the script that writes them

**Files:** Create `src/config/usage-actions.ts`, `scripts/ops/usage-actions.ts`, `test/node/policy/usage-actions.test.ts`.

**Interfaces:**
`UsageAction = { name: string; where: "site" | "app" | "server"; event: string; properties?: Readonly<Record<string, string | boolean>> } | { name: string; where: "site" | "app"; pageview: string }`;
`USAGE_ACTIONS: readonly UsageAction[]` as below. The script, `node --env-file=.env.posthog scripts/ops/usage-actions.ts [--apply]`,
dry-runs by default with `POSTHOG_API_KEY` from `.env.posthog`: it lists project 384810's actions, creates or updates
them by name (never deletes), and sets the project's recording, console, network and autocapture settings from
SPIKE.md.

Actions. Site pageviews: "Opened the home page" `^/$`, "Opened a city page" `^/areas/`, "Opened a guide" `^/guides/`,
"Started booking" `^/(book|r/)$`, "Opened an invite link" `^/r/$`, "Opened a payment link" `^/pay`. Site events:
Watched the hero film, Started a try-on, Uploaded a photo (`try_on_gate_shown`), Gave a number for the look
(`try_on_claimed`), Made a try-on look, Try-on failed, Gave name and number (`generate_lead` page book), Entered a
pincode (`booking_step` form served true), Area not served (served false), Picked a consultation time (`booking_step`
address), Booked a consultation, Joined the waitlist, Tapped WhatsApp, Tapped call. App pageviews: Opened the app (any),
Opened a visit `^/visits/:id$`, Compared hair systems, Opened photos, Opened rewards; app events: the eleven in
`AppUsageEvent`. Server: the nine in `SERVER_USAGE_EVENTS`, plus "Paid by link" (`first_fit_paid` or `service_paid`
with `by_link` true).

- [ ] **Step 1: Write the failing test.** Exhaustive
      `Record<SiteUsageEvent["name"] | AppUsageEvent["name"] | ServerUsageEvent, true>` maps checked against
      `USAGE_ACTIONS`: every event has an action, no action names an unknown event, plain names are unique and contain no
      `_`.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run test/node/policy/usage-actions.test.ts`.
- [ ] **Step 3: Write the file and the script.** Owner approval of the plain names, asked without blocking.
- [ ] **Step 4: Run it to see it pass.** Same; the dry run `node --env-file=.env.posthog scripts/ops/usage-actions.ts`
      prints the plan and writes nothing.
- [ ] **Step 5: Commit** (after the owner's yes on the names).
      `git add src/config/usage-actions.ts scripts/ops/usage-actions.ts test && git commit -m "feat(ops): the named actions Care and Growth pick from"`

### Task 14: Privacy policy 1.02, the ADR, docs

**Files:** Modify `site/src/content/site/privacy-policy.ts:12-13`, the providers paragraph (≈156) and the cookies
section (≈170); `src/config/legal-versions.ts:4` (`privacy: "1.02"`). Create `docs/decisions/0364-posthog.md`
(`npm run adr-index`). Modify `docs/tracking.md`, `docs/site.md` ("Adding the analytics IDs"), `docs/provisioning.md`
(PostHog organisation, the Worker's key), `docs/go-live.md` (`ANALYTICS_CLIENT_KEY` confirmed, `POSTHOG_API_KEY`, the
actions script), `docs/env-files.md` (`.env.posthog`), `docs/open-points.md` (the owner's items). Test:
`test/node/site/site-content.test.ts:319-322`.

- [ ] **Step 1: Write the failing test.** Bump `LEGAL_VERSIONS.privacy` to `"1.02"` first; the test expects the page's
      `version.number` to equal it.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run test/node/site/site-content.test.ts` → 1.01 ≠ 1.02.
- [ ] **Step 3: Draft the wording**: PostHog among the providers, visits recorded with what is typed hidden, how to turn
      it off (the cookie bar on the site, Profile › Privacy in the app). Send it to the owner, asking whether counsel
      should see it, without blocking. Write the ADR and the docs.
- [ ] **Step 4: Run it to see it pass** (after the owner's yes). `npx vitest run test/node/site test/node/architecture`.
- [ ] **Step 5: Commit.** `git add site/src/content src/config/legal-versions.ts docs && git commit -m "docs: privacy policy 1.02 names PostHog; ADR 0364"`

### Task 15: The gate, the review, the push, the production check

- [ ] **Step 1:** `npm run verify`, `npx vitest run test/node/architecture`, `npx knip --no-progress`; rebuild all four
      apps; `npx playwright test --project=390 --project=1440 --project=app` on the e2e files this PR touched; Lighthouse.
      Quote each result line.
- [ ] **Step 2: Screenshots** at 360 and 390 px (the app's also at 130% text), outside every `test-results/`: Profile ›
      Privacy, the console's client privacy tab, `/privacy`, one /book step and one try-on step showing no visual change.
- [ ] **Step 3: Review.** `ui-guard` (shots and the design file the screens follow), `security-reviewer`, `reviewer`
      (DESIGN.md and this plan), in parallel, each given the checks above; record each verdict with
      `node .claude/hooks/review-gate.mjs record <ui|security|logic> <PASS|FAIL> <key> "<line>"`; fix, commit, review
      again as the rule says.
- [ ] **Step 4: Push.** `git fetch origin && git push -u origin feat/posthog-pr1`; open the PR with one short note.
- [ ] **Step 5: Release, on the owner's go only.** Confirm `ANALYTICS_CLIENT_KEY` with
      `wrangler secret list --env production` (names only); put the narrow `POSTHOG_API_KEY`; migrations 0254–0256;
      mm-api, site, app. Then, with the owner's go, `scripts/ops/usage-actions.ts --apply`. Then one supervised
      anonymous visit on maneman.in: events arrive and the recording replays masked; delete that person and session
      with the setup key.

## PR 2 outline: cohorts in the console (branch `feat/posthog-pr2`, after PR 1 merges)

- **2.1 Spike (dev PC, read-only)** against project 384810 with the setup key: list cohorts tagged `console`
  (`GET /api/projects/384810/cohorts/`); a cohort's distinct IDs and a key's last 10 events through
  `POST /api/projects/384810/query/` (HogQL), confirming the syntax and the 2,400/h limit; the person and
  latest-recording link formats. Answers, keys replaced, saved as `test/worker/fixtures/posthog/*.json`; PostHog's
  recalculation hour noted in SPIKE.md.
- **2.2 Boards first:** Growth › Cohorts, the cohort page, the client page panel and the Care chat panel, in the
  console's design language under `design/`, approved by the owner before any build.
- **2.3 Migration (next free number):** `usage_cohorts(posthog_id INTEGER PRIMARY KEY, name, members, joined_today, synced_at, removed_at)`;
  `usage_cohort_members(cohort_id, person_id REFERENCES people(id), joined_at, left_at, PRIMARY KEY (cohort_id, person_id, joined_at))`;
  the new-table registrations; erasure deletes members.
- **2.4 Provider:** `UsagePlatform` gains `taggedCohorts(tag: "console"): Promise<CohortRef[]>`,
  `cohortKeys(id: number): Promise<string[]>`, `recentActions(key: string, limit: 10): Promise<RecentAction[]>`, through
  `vendorFetch` to `${POSTHOG_API}/api/projects/384810/…` with `Bearer apiKey`; the stub serves the fixtures.
- **2.5 Sync:** `syncCohorts(db, platform, run): Promise<SyncCount>`, a daily slot an hour after PostHog's
  recalculation; keys mapped through `usage_keys` (unknown keys counted, nothing kept of them); joins and leaves
  written; erased people and test records skipped. Worker tests on the fixtures.
- **2.6 Routes (ops surface):** `GET /api/cohorts`; `GET /api/cohorts/{id}` (members: name, city, stage, joined,
  "WhatsApp" or "call", filtered by `clientInReach`); `GET /api/clients/{id}/usage` (cohorts, last 10 named actions
  cached 5 minutes a person, PostHog person and recording links). Each in `ROUTE_NEEDS`
  (`src/policy/console-routes.ts`): Growth manages, Care agents and managers read, city and zone managers read within
  their places. `npm run openapi`.
- **2.7 Console UI** from `packages/ui` only, per the boards: the Cohorts and cohort pages under Growth, a usage panel
  on the client page and beside the Care chat. DOM tests hold the coverage floors (31% lines, 24% branches); ops e2e
  with `--repeat-each=4`; screenshots at 360 and 390.
- **2.8** ADR, `docs/tracking.md`, review, push. After the owner's go: a test cohort tagged `console` in production
  syncs and shows in the console (staging cannot: stub).

## PR 3 outline: message a cohort (branch `feat/posthog-pr3`)

- **3.1 Templates:** cohort templates in `src/config/message-templates.ts` and `src/config/approved-templates.ts`, words
  by the owner, submitted through `scripts/ops/whatsapp-templates.ts --submit`; built against the stub until WhatsApp
  approves.
- **3.2 Migration (next free number):** `cohort_sends(id, cohort_id, template, person_id, outcome CHECK IN ('queued','to_call','skipped'), why, message_id, created_at)`,
  indexed `(person_id, template, created_at)`; the new-table registrations.
- **3.3 Setting:** the gap between two sends of one cohort template to one person, an ops input (default 30 days;
  `npm run settings`).
- **3.4 Plan:** `cohortSendPlan(db, cohortId, template, now): Promise<{ sending: string[]; toCall: CallRow[] }>`.
  Sending: members holding `whatsapp_launches`, not erased, not test records, not asked us to stop, outside the gap.
  To call: every other contactable member, minus anyone who replied STOP or withdrew any WhatsApp consent, anyone
  marked not to be contacted, erased clients and test records; those who stopped sharing with Google/Meta stay. Worker
  tests per rule. A STOP reply withdraws what the client gave and records their no to each WhatsApp purpose they had
  said nothing on (`stopByReply`, `src/domain/messages/stop-messages.ts`), so "withdrew any WhatsApp consent" holds
  every STOP.
- **3.5 Send:** `sendToCohort(db, deps, plan, staff): Promise<SendCount>` through `queueMessageOnce` at the paced line
  (`src/domain/messages/paced-line.ts`), each with its stop link; an Activity (audit_log) entry; a
  `cohort_message_sent` row through `usageEventRow` (`SERVER_USAGE_EVENTS` and the CHECK widened); "Sent a cohort
  message" added to `USAGE_ACTIONS`.
- **3.6 Routes:** `POST /api/cohorts/{id}/sends` (Growth only, idempotency key, "4 of 12 will get it; 8 to call"
  before the confirm) and `GET /api/cohorts/{id}/calls`; each call line says the call is about the person's own visit,
  quote or problem, never a sales pitch (TRAI).
- **3.7 Console UI:** a "Send WhatsApp message" drawer (template, count, confirm) and the call list; boards first; DOM
  tests, e2e, screenshots.
- **3.8** ADR, docs, review, push; production only on the owner's go, after WhatsApp approves the templates.

## Risks

1. **The Worker key is needed at PR 1's release**, not PR 2's: deletion is in PR 1. The owner makes one narrow key
   now (project 384810 only; `query:read`, `cohort:read`, `person:write`) so PR 2 needs no second ask. Until it is set,
   deletions wait and ops are alerted.
2. **`ANALYTICS_CLIENT_KEY`** must exist in production before mm-api runs with `POSTHOG_PROVIDER=posthog`. It does
   (set 12 October); Task 15 confirms the name.
3. **Free plan:** data past 1M events or 5,000 recordings is dropped silently. The recording rate is the lever; watch
   PostHog's usage page in the first month.
4. **Request volume:** each recording batch is one mm-api request; the forwarder writes no log line per request and
   its rate limit binding touches no D1.
5. **Conflicts with `feat/book-pincode-first`:** it edits `history.ts`, `Consultation.tsx` and `e2e/book-fixtures.ts`
   too. Whichever merges second resolves them and wires `/api/lead/served`.
6. **The first real traffic is production.** Staging runs the library but its forwarder sends nothing on, so Task
   15's supervised check is the only proof that PostHog receives what we send.
7. **Guesses the owner confirms with the action names:** "Paid by link" as `by_link` from `payment_links`; "Uploaded a
   photo" as `try_on_gate_shown`.
