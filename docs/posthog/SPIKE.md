# PostHog spike: the build, the site's security rules, the recordings

6 December 2026, PR 1's first task (docs/posthog/PLAN.md, Task 1). The probe page and its test were thrown away; what
they showed is below. Nothing in the site's security policy had to change.

## The library

`posthog-js` **1.456.7**, pinned exactly: the newest release older than the three days `.npmrc` asks of every package
(`min-release-age=3`; 1.457.x was too new on 6 December).

Builds measured, each bundled with esbuild (minified, ESM) and gzipped at level 9:

| Entry                                                                            | Raw (bytes) | Gzipped (bytes) |
| -------------------------------------------------------------------------------- | ----------: | --------------: |
| `posthog-js/full/no-external` (everything inlined)                               |     841,901 |         260,350 |
| `posthog-js/no-external` + `posthog-recorder`                                    |     695,007 |         222,070 |
| slim core (`dist/module.slim.no-external`) alone                                 |     176,991 |          56,908 |
| slim core + replay, autocapture, history and dead clicks extensions, no recorder |     227,274 |          73,856 |
| the same + `dist/posthog-recorder` (rrweb)                                       |     473,774 |         155,303 |

**Chosen:** the slim core with only the extensions we use, passed through `__extensionClasses` as PostHog's docs show
for the slim bundle (`SessionReplayExtensions`, and from `AnalyticsExtensions` only `autocapture`,
`historyAutocapture` and `deadClicksAutocapture`). PostHog marks the slim bundle experimental; it is pinned, and the
masking and leak tests (PLAN Tasks 2, 5, 7, 8) run against it on every change.

**The recorder is its own chunk, loaded only when the tab's session is picked for recording**, as PostHog itself loads
it lazily. A visit that is not recorded downloads about 74 KB gzipped instead of 155 KB. So the browser module has
two chunks, not one:

| Chunk            | Holds                                     | Built by Vite, gzipped |         Budget (× 1.1, up to a KB) |
| ---------------- | ----------------------------------------- | ---------------------: | ---------------------------------: |
| `usage-library`  | slim core + the four extensions + options |    about 71 KB (55+16) | set in Task 2 from the built chunk |
| `usage-recorder` | `posthog-recorder` (rrweb)                |                75.0 KB | set in Task 2 from the built chunk |

The recorder must be imported **before** `init`: in a no-external build the replay extension looks for
`window.__PosthogExtensions__.rrweb` and `initSessionRecording` and cannot fetch them.

## Under the site's rules

The probe ran on a site page under the built `_headers` (Trusted Types required for scripts, `style-src 'self'`
with hashes, `connect-src 'self'`), with `/api/usage/**` answered by the test:

- no `securitypolicyviolation`, no report to `/api/csp-reports`, no Trusted Types refusal;
- no request to any host but the page's own (no script, worker, font or style fetched from PostHog);
- no worker, no injected style.

The client app's policy (`packages/web-kit/headers.ts`) is looser on every directive PostHog touches (no Trusted
Types, `style-src 'unsafe-inline'`), so the site's result covers it. The service worker's part (the chunks fetched
from the network, never precached) is pinned in Task 7's e2e.

## What the library asks of the forwarder

With `api_host` set to `${origin}/api/usage`, feature flags, surveys, product tours, conversations, web experiments
and external loading off, the library made only these requests:

| Method | Path (under `/api/usage`) | Body                                   | Goes to                           |
| ------ | ------------------------- | -------------------------------------- | --------------------------------- |
| GET    | `/array/{token}/config`   | none                                   | `https://eu-assets.i.posthog.com` |
| POST   | `/e/`                     | gzip bytes, `Content-Type: text/plain` | `https://eu.i.posthog.com`        |
| POST   | `/s/`                     | gzip bytes, `Content-Type: text/plain` | `https://eu.i.posthog.com`        |

No query string was sent; the forwarder passes any it gets. `/array/{token}/config.js` (a script) and `/static/*` are
never forwarded: nothing is loaded at run time. `USAGE_PATHS` is those three and, found on the first production
visits (7 December 2026), `/i/v0/e/`: PostHog's own settings name it in `analytics.endpoint`, and the library sends
events there once it has read them. The spike's settings, below, did not.

**The remote config the stub answers** (the shape `RemoteConfig` in `@posthog/browser-common` gives), which starts
recording:

```json
{
  "analytics": { "endpoint": "/i/v0/e/" },
  "supportedCompression": ["gzip-js", "base64"],
  "sessionRecording": { "endpoint": "/s/" },
  "autocapture_opt_out": false,
  "capturePerformance": false,
  "heatmaps": false
}
```

**Masking set in code wins over PostHog's project settings**, field by field, only where the code sets it
(`LazyLoadedSessionRecording._masking`). So every one of `maskAllInputs`, `maskTextSelector`, `blockSelector` and
`maskAllElementAttributes` is always set in our options: a change in PostHog's "Privacy and masking" screen can
never unmask a field we left unset.

## Recordings and `before_send`

- `before_send` sees every event, `$snapshot` included, with `$snapshot_data` an array of rrweb events; a type-4
  (meta) entry carries `data.href`. Cleaning `$current_url` alone is not enough.
- `session_recording.compress_events: false` keeps each rrweb event plain JSON inside the gzipped request, so tests
  read recordings with one `gunzip` (PostHog still gzips the request).
- With `defaults: "2026-08-30"`, `disable_capture_url_hashes` is on: no event or `href` carries a fragment. Our own
  `before_send` cleans them too.
- Proved on the probe: with `maskAllInputs: true` a typed number never appears; `maskTextSelector: "*"` masks every
  text node (the app's setting); an element matching `blockSelector` (`img, video, canvas, picture` in the app,
  `.ph-no-capture` on the site) is sent as an empty placeholder; an element with class `ph-mask` has its text masked.
- The site's own address tidying (`startAnalytics`) removes non-campaign query keys before PostHog starts.

## Bots

PostHog drops every event from a browser whose `navigator.webdriver` is true, Playwright's included. Production keeps
that filter; **local and staging set `opt_out_useragent_filter: true`**, so tests see the events (marked
`$browser_type: "bot"`). Neither sends anything on: the forwarder there is the stub.

## Options used (names as in the pinned version)

`api_host`, `defaults: "2026-08-30"`, `persistence: "localStorage"`, `person_profiles: "identified_only"`,
`opt_out_useragent_filter`, `autocapture: { dom_event_allowlist: ["click"] }`, `rageclick`, `capture_dead_clicks`,
`capture_heatmaps: false`, `capture_performance: false`, `capture_exceptions: false`, `disable_surveys`,
`disable_product_tours`, `disable_conversations`, `disable_web_experiments`, `advanced_disable_feature_flags`,
`disable_external_dependency_loading`, `enable_recording_console_log: false`, `mask_all_text`,
`mask_all_element_attributes`, `disable_session_recording`,
`session_recording: { maskAllInputs, maskTextSelector, blockSelector, maskAllElementAttributes, compress_events, recordHeaders: false, recordBody: false }`,
`before_send`, `__extensionClasses`.

## PostHog's API (from posthog.com/openapi.json and the API overview, 6 December 2026)

- **Capture from the server:** `POST https://eu.i.posthog.com/batch/`, no auth header, body
  `{ "api_key": "<project token>", "historical_migration": false, "batch": [{ "event", "distinct_id", "timestamp" (ISO 8601), "uuid", "properties": { "$set": { … } } }] }`.
  200 on success (which does not promise ingestion); 401 `{"type":"authentication_error","code":"invalid_api_key"}`
  for a bad token; 400 `invalid_payload` for a malformed body; 20 MB a request.
- **Forget a person:** `POST https://eu.posthog.com/api/projects/384810/persons/bulk_delete/` with
  `Authorization: Bearer <personal key>` (scope `person:write`), body
  `{ "distinct_ids": ["<key>"], "delete_events": true, "delete_recordings": true }`, at most 1,000 IDs. Answers 202;
  `persons_queued_for_deletion` counts, `deletion_errors` lists failures. Events are deleted later in a quiet hour;
  recordings are crypto-shredded. It takes our key directly: no lookup first.
- **Actions:** `GET|POST /api/projects/384810/actions/`, `PATCH /api/projects/384810/actions/{id}/` (scopes
  `action:read`, `action:write`), body `{ "name", "description", "tags", "steps": [{ "event", "url", "url_matching": "contains"|"regex"|"exact", "properties": [{ "key", "value", "operator": "exact", "type": "event" }] }] }`.
- **Project settings:** `PATCH /api/organizations/{organization_id}/projects/384810/` (scope `project:write`, the
  setup key only), fields `session_recording_opt_in`, `session_recording_sample_rate` (decimal string),
  `session_recording_minimum_duration_milliseconds`, `capture_console_log_opt_in`, `capture_performance_opt_in`,
  `autocapture_opt_out`, `autocapture_exceptions_opt_in`, `autocapture_web_vitals_opt_in`, `heatmaps_opt_in`,
  `capture_dead_clicks`, `surveys_opt_in`, `recording_domains`, `anonymize_ips`, `session_recording_masking_config`.
- **Rate limits per personal key:** query 2,400 an hour; analytics reads 240 a minute and 1,200 an hour; other reads
  and writes 480 a minute and 4,800 an hour. Public capture endpoints have none.

## The recording rate

GA4's production sessions cannot be read from here (no GA4 access on this machine), so the rate is **0.5**, as the
plan says for that case. It is one constant (`USAGE_PROJECTS.production.recordingRate`); PostHog's usage page is
read in the first month (plan, Risks 3) and the rate lowered if recordings near 5,000 a month.

## PR 2: cohorts (6 Dec 2026, the Worker key, read-only)

- **The Worker key's scopes reach both:** `GET /api/projects/384810/cohorts/?limit=100` and
  `POST /api/projects/384810/query/` answer 200. No rate-limit headers come back; the documented 2,400 queries an hour
  stand.
- **Cohorts carry no tags** on this plan (no `tags` field). A cohort is shown in the console when its description holds
  `[console]`. Fields read: `id`, `name`, `description`, `deleted`, `is_static`, `is_calculating`,
  `last_calculation` (ISO 8601), `count`. The project holds one cohort today, PostHog's own "Internal / Test users".
- **Recalculation:** "Internal / Test users" was last calculated at 21:12 UTC; the sync reads a cohort only when its
  `last_calculation` is different from what we hold and it is not `is_calculating`.
- **A cohort's keys:** HogQL `SELECT distinct_id FROM person_distinct_ids WHERE person_id IN COHORT <id>`, columns
  `["distinct_id"]`. A cohort PostHog no longer has answers 400 `{"type":"validation_error","code":"hogql_query_error",
"detail":"Could not find cohort with ID …"}`.
- **A key's recent events:** HogQL `SELECT event, timestamp, properties.$session_id FROM events WHERE distinct_id = {key}
ORDER BY timestamp DESC LIMIT 10` with `values: { key }`; types `String`, `DateTime64(6, 'UTC')`, `Nullable(String)`.
- **As built (6 Dec, after review):** the list is read a page at a time (`?limit=100&offset=<n>`, its `next` null on
  the last); a cohort's keys are ours alone, `AND match(distinct_id, '^[0-9a-f]{32}$') ORDER BY distinct_id LIMIT
10001`; a key's events are its person's, `WHERE person_id IN (SELECT person_id FROM person_distinct_ids WHERE
distinct_id = {key})`, so pages opened before PostHog was told the key count. All three answered 200 under the
  Worker key.
- **Links:** a person `https://eu.posthog.com/project/384810/person/<key>`; a recording
  `https://eu.posthog.com/project/384810/replay/<session id>`.
