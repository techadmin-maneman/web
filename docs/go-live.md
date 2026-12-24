# Going live

The checklist that takes the site and the apps to production. **Production goes live with the apps** (`docs/open-points.md`, item 82, the owner's ruling of 19 November 2026, which replaced the site first and the apps later): the site's release and the apps' release below go out together. The site's release puts the public site, the try-on and booking a consultation on `maneman.in`; the apps' release puts the client app, the technician app, the ops console and payments on theirs.

Nothing reaches production while a point in `docs/open-points.md` is open, except its engineering follow-ups. Each step here names the point it closes, who does it, and the section of `docs/runbook.md` (RB) that has the commands. `W` is `node node_modules/wrangler/bin/wrangler.js`. Tick a box when the step is done, and record the date where the open point says so.

## Where production stands, checked 11 October 2026

- **Code:** 268eaa4, of 21 September 2026, with migrations to 0004: no release since. The next release carries every migration since.
- **Surfaces:** the public surface alone (`ENABLED_SURFACES`, `src/config/environments.ts`); `mm-site` serves the coming-soon page (`PRODUCTION_LIVE`, `site/src/lib/flags.ts`) from the next release; until then, the bare placeholder of 21 September 2026.
- **Providers** (`wrangler.jsonc`, `env.production.vars`): CRM `zoho`, WhatsApp `evolution` with `MESSAGING_ENABLED` `"false"`, Books, payments and the geocoder `none`, `SELF_SERVE_BOOKING` `"false"`.
- **Apps:** `mm-app-production` exists with no route. The release leaves every app alone until its surface is switched on (item 152, fixed 27 September 2026).

## 1. Now, in parallel

Nothing here needs a release. The first two have dates.

**The owner**

- [x] **Zoho Books Professional,** bought 8 October 2026 (item 4). FSM's trial lapses: no plan is bought (ADR 0110).
- [x] **Workers Paid,** bought 6 October 2026 (ADR 0112). The zone stays on the Free website plan.
- [x] **Zoho CRM Professional,** bought 6 October 2026: the sync writes 11 custom fields on a Lead, past Standard's 10.
- [x] **Razorpay's KYC** for live mode (item 6): live keys answered orders, payments and settlements on 1 December 2026.
- [ ] **Start DLT registration** for SMS login codes (item 37): the entity, a sender ID and the login-code template.
- [ ] **A dedicated WhatsApp number** on its own Evolution instance, its webhook to us (item 38; provisioning, step 12, and "The WhatsApp number is banned" for moving a number).
- [ ] **Fix staging's Google key** (item 54; provisioning, step 13): in Google Cloud, on the key's project, enable the **Places API (New)** and the **Geocoding API**; link billing; restrict the key to those two APIs and give it **no application restriction by website**, since our server calls it; set the quotas provisioning, step 13 lists. Then save an address on app-staging with a building chosen from the list and check it carries a pin (provisioning, step 13, "If the address search misbehaves").
- [ ] **Make the repository private, before the site's release** (items 88 and 89). It is public for free Actions minutes, so its briefs, rulings, prices and runbooks are readable by anyone. Buy GitHub Team, switch the repository to private, then require every `ci.yml` job on `main`, limit the `production` environment to `main`, and check whether required reviewers on a private repository's environment need a higher plan.
- [x] **The console's permissions on staging** (ADRs 0109 and 0189): on since 26 May 2026.
- [ ] **Zoho tokens** (provisioning, step 8 and 11b.1): a Self Client refresh token for scripts and proofs alone (item 32); the CRM token again with `ZohoCRM.modules.contacts.ALL` (item 21); and every token with only the scopes its sync uses (item 36).
- [ ] **The CRM** (provisioning, step 8): `node --env-file=.env.crm-<env> scripts/ops/setup-crm.ts --check`, then without `--check`, then `node --env-file=.env.worker-<env> scripts/ops/check-zoho-setup.ts` (item 34); and, by hand, the one workflow rule: contact consent becoming true assigns an owner, nothing firing for "Try-on — delivery only" (item 35).
- [ ] **The technicians:** each one added in the console's Technicians with their mobile number, city and zone; your own as well, to sign in to the technician app yourself.
- [ ] **Books:** delete the receipt `4242595000000065003`, which a proof seeded for a payment that never happened (item 19).
- [ ] **Staging's invite previews:** in Cloudflare Zero Trust, an Access application for `staging.maneman.in` with a Bypass / Everyone policy on the paths `r/`, `images/` and `api/og/`, so WhatsApp can fetch an invite's page and card (provisioning, step 10b, with the check that WhatsApp's crawler gets through; provisioning, step 10 has the same for `api/result/`).
- [ ] **Material and words:** the home page's cleared material (items 73 to 81); the house referral card, 1200 x 630 under 300 KB (item 52); the Grievance Officer's name and address for the privacy page (item 51); the GA4 and Meta Pixel IDs (item 84); your wording in the texts file (items 39, 41, 42 and 45).
- [ ] **Staff sign in with Google Workspace** (provisioning, step 3, "Staff sign in with their maneman.in Google accounts"): create the OAuth client in Google Cloud, enforce 2-Step Verification in the Google Admin console, and send the client ID and secret to whoever sets up Access.
- [ ] **Counsel and the CA:** send each their brief (counsel: items 22, 23, 40, 41, 44, 55, 63, 69, 146, 148 and 149; the CA: items 2, 3, 9, 14, 16 and 17).

**Attribution and conversions** ([ADR 0288](decisions/0288-attribution-and-conversions.md),
[tracking](tracking.md))

- [x] **Google Ads' conversion actions** for a consultation booked, one done, a first fit paid and a service paid, and
      the service account `mm-conversions@mane-man-maps.iam.gserviceaccount.com` added to the Ads account (owner, 20
      November 2026). Google took a validate-only upload of each the same day.
- [x] **Staging's Google secrets** (22 November 2026): `GOOGLE_ADS_CUSTOMER_ID`, the four `GOOGLE_ADS_ACTION_*` IDs,
      and the key file's contents as `GOOGLE_SERVICE_ACCOUNT_KEY`. Staging stays in test mode (`CONVERSIONS_TEST_MODE`,
      `wrangler.jsonc`): Google checks each event and counts none.
- [x] **GA4** (owner, 2 December 2026): `generate_lead` and `call_click` are key events in staging's and production's
      properties, and production's are imported into Google Ads: the lead as action 7926042669 (secondary), a call
      click as 7926045252 (primary). The site carries no Ads tag of its own. `e2e/site-staging/lead.e2e.ts` showed
      the site sending `generate_lead` with its event ID and the hashed number (2 December 2026); the import itself is
      Google Ads' setting.
- [x] **GA4 audiences** (owner, 2 December 2026): "RT - Site visitors 30d, no lead" (`16463281106`) and "RT - Try
      or book starters 30d, no lead" (`16463172182`), each leaving out `generate_lead`; and "All Users" on the Google
      Search campaign in observation mode ([tracking](tracking.md), "GA4 audiences").
- [x] **Meta's dataset** `4633949850213113` ("Mane Man", the Mane Man portfolio's), its Conversions API token and the
      Test Events codes, in the git-ignored `.env.meta-conversions`; a Lead, a Purchase and a ConsultationDone sent
      through our own code showed in Test Events (owner, 20 November 2026). The site's production Pixel is the same
      dataset. `maneman.in` is verified for it.
- [x] **Staging's Meta secrets** (22 November 2026): `META_DATASET_ID`, `META_CAPI_TOKEN`, and the **Offline** view's
      test code as `META_TEST_EVENT_CODE` (four of the five events are offline ones). Unused since 13 December 2026:
      staging sends Meta nothing ([ADR 0398](decisions/0398-staging-sends-meta-nothing.md)).
- [ ] **Try-on looks shared** ([ADR 0362](decisions/0362-tryon-look-shared.md), [tracking](tracking.md), "A try-on
      look shared"):
  - **GA4's Measurement Protocol secret, production, done:** `GA4_MP_API_SECRET` is set (its name seen in the
    Worker's secrets, 3 December 2026).
  - **Owner, staging:** not set (3 December 2026). In GA4 property `565265106`, Admin › Data streams › the staging web
    stream (`G-4FDVTM1EHH`) › Measurement Protocol API secrets, a secret named `mm-api`; set it as
    `GA4_MP_API_SECRET` (`npx wrangler secret put GA4_MP_API_SECRET --env staging`). Until it is set staging's GA4
    signals wait; Meta's are answered by the stand-in.
  - **Developer, once each secret is set:** see the first `tryon_look_shared` in GA4 (Realtime on production,
    DebugView on staging). GA4 answers a wrong secret as it does a right one, so nothing of ours notices one.
  - **Owner:** keep `tryon_look_shared` off GA4's key events, so Google Ads never imports it as a conversion.
  - **The audiences, made:** Meta's "RT - Try-on look shared 30d, no lead" (`120262156356970370`) and GA4's "RT -
    Try-on look shared 30d, no lead" ([tracking](tracking.md), "A try-on look shared"); targeted only once the owner
    adds them to an ad set or campaign. Meta's "RT - Leads 180d (exclusion)" (`120262135714950370`) now covers `Lead`
    or `Contact`.
- [ ] **Click-to-WhatsApp ads' conversions** (ADR 0345):
  - **Meta's side, done** (owner, 2 December 2026): Page `1414059831782940` linked to +91 90345 72990, and the
    click-to-WhatsApp ad set `120262136366100370`, paused, optimising for conversations ([tracking](tracking.md),
    "Click-to-WhatsApp ads").
  - **Owner:**
    - a Meta app of type Business in the Mane Man portfolio, asking for `whatsapp_business_management` and
      `whatsapp_business_manage_events`;
    - a system user given the WhatsApp account `1801537914505774` ("Mane Man - MSG91"), the chats dataset
      `1643288730812622` and the app;
    - two tokens from it, in `.env.meta-conversions`: one with `whatsapp_business_management` for the dataset lookup,
      used once and then revoked; and one with `whatsapp_business_manage_events` alone, never expiring, for the
      Worker, so a leak of the Worker's cannot change our WhatsApp account;
    - Meta's own reading of events from our chats turned off, or each sale counts twice.
  - **Developer:**
    - done: `POST /1801537914505774/dataset` made the dataset linked to the account, `1643288730812622` ("Mane Man -
      WhatsApp chats", 3 December 2026; [tracking](tracking.md)), as the account had none;
    - done: `META_WABA_ID`, `META_CHATS_DATASET_ID` and `META_CHATS_TOKEN` set on production with Meta's others;
    - a test event through our own code: the chats dataset has had none yet. Where the chats token cannot reach it,
      Meta refuses the send, the event goes the main way and ops are told once.
  - **Check:** a ₹100 click-to-WhatsApp ad, tapped from a phone that never wrote to us, shows its click ID in MSG91's
    webhook log and on the chat's touch.
- [ ] **Converted clients lists** ([ADR 0355](decisions/0355-converted-clients-audiences.md)):
  - **Owner:**
    - a system user in the Mane Man portfolio given ad account `29024836017144602` (Manage campaigns), and an app with
      `ads_management`; one token from it with `ads_management` alone, never expiring, in `.env.meta-conversions` as
      `META_AUDIENCE_TOKEN`, for production; staging, which sends Meta nothing, takes the one that only reads spend
      (below);
    - Meta's Custom Audience terms accepted for the ad account, and Customer Match's in Google Ads.
  - **Developer:** each environment's three in one `W secret bulk`, beside its Meta and Google secrets, the JSON piped
    in: staging `GOOGLE_ADS_AUDIENCE_LIST_ID` `9514232390`, `META_AUDIENCE_ID` `120262129444580370` and its own token;
    production `9514232387`, `120262129444360370` and production's token, on the owner's go. `META_AUDIENCE_ID` without its
    token stops the Worker; another environment's list is refused at start.
  - **Check:** Google took our own validate-only add and removal of a made-up number for both lists (2 December 2026).
    On staging, a first fit paid by a client who is not a test record shows both `audience_members` rows `added`
    within five minutes.
- [x] **Production's secrets** as staging's, at launch (1 December 2026), with `CONVERSIONS_TEST_MODE` `"false"`
      and `CONVERSIONS_FROM` 26 November 2026, before production served anyone; the item as written:
      `CONVERSIONS_FROM` in `wrangler.jsonc`'s production vars set to the launch day: nothing that happened before it
      is sent, and production will not start with a platform on and no day set. Set them all with one
      `W secret bulk --env production`, the JSON piped in, never typed or written to a file: a Worker with some of a
      platform's secrets and not the others refuses to start, so one `secret put` at a time stops the API between them.
      Checked 2 December 2026 with calls that record nothing: Meta's events edge took the token (400, code 100, for an
      empty batch, where a bad token gets code 190), and Google gave the service account its token (200) and took a
      validate-only ingest (200); production's cron had sent a consultation booked to both at 09:56 UTC.
- [ ] **Spend, read from the ad accounts** ([ADR 0400](decisions/0400-ad-spend-from-the-ad-accounts.md)); never Zoho
      Analytics' ad connectors, or spend counts twice. Meta's is read with `META_AUDIENCE_TOKEN`; staging, which keeps
      no list there, wants one of its own with `ads_read` alone in place of production's. Google's, for staging and then
      production:
  - A service account named `mm-ads-read` in the Google Cloud project whose Google Ads API access is Explorer or higher
    ("ManeMan MCP"; `mane-man-maps` has test accounts only), its JSON key kept as `.env.google-ads.json`.
  - Its e-mail added to the Google Ads account, **Admin** → **Access and security**, as **Read only**.
  - The key's contents set as `GOOGLE_ADS_READER_KEY`, piped in, never typed.
  - Each account's time zone is Asia/Kolkata, so its days are ours.
  - Google Ads spend typed with no campaign for the last 30 days taken off: the account gives those days from then on.
  - **Check:** at ten past the hour, Growth › Spend lists entries from **Ad account** whose month's total is the Google
    Ads and Meta Ads Manager totals for the same days, and no `ad_spend:` alert is open.

**PostHog** ([ADR 0365](decisions/0365-posthog.md), [tracking](tracking.md), "PostHog")

- [x] **The organisation and its project** (owner, 6 December 2026): "Mane Man", in PostHog's EU region, owned by
      tech@maneman.in, on the free plan with no card; one project, production's, `384810`. Its token is public and in
      `packages/web-kit/usage-ids.ts`; staging and local runs send to no project.
- [x] **`ANALYTICS_CLIENT_KEY` on production** (its name seen in the Worker's secrets, 6 December 2026): the key a
      client is known by in PostHog is made with it, as the warehouse's is. Without it the API hands out no key and
      sends no milestone.
- [x] **Developer, on the owner's go, before the release that carries it** (done 7 December 2026), in this order, so PostHog discards the
      first visitor's address and records only the tabs the pages pick:
  - The named actions and the project's settings: `node --env-file=.env.posthog scripts/ops/usage-actions.ts`, read
    what it would do, then the same with `--apply`. Run it again whenever `src/config/usage-actions.ts` changes.
  - `POSTHOG_API_KEY` on production, from the Worker's key in the git-ignored `.env.posthog` (`POSTHOG_WORKER_KEY`, a
    personal key limited to project 384810 with `query:read`, `cohort:read` and `person:write`, never the setup key
    beside it), piped to
    `W secret put POSTHOG_API_KEY --env production`. Until it is set, clients erased or who turned measurement off
    wait to be deleted in PostHog, and ops are told once (`usage_forget_held`).
- [ ] **Check, after the release:** a visit to maneman.in shows in PostHog's Activity within a minute, its address
      cleaned; a recording of it hides every field; a booking with a proved number joins the visit to a person whose
      properties are our facts, never an address; the next five-minute run sends its `consultation_booked`.
- [ ] **Check, after the release that names clients** ([ADR 0390](decisions/0390-a-clients-name-and-number-in-posthog.md)):
      /privacy reads 1.05; the morning after, PostHog's People finds a client by part of their name and by part
      of their number.
- [ ] **Check, after the release that carries cohorts in the console** ([ADR 0366](decisions/0366-posthog-cohorts-in-the-console.md)):
      a test cohort in PostHog with `[console]` in its description shows in Growth › Cohorts within the hour, with
      the clients we know in it; a client in it shows the cohort and their newest actions on How they found us.

**Ops, or a developer with the Cloudflare account**

- [x] **Production's resources** (item 86; provisioning, step 1); `check-buckets.ts production --strict` passed after the launch release:

  ```sh
  W r2 bucket create mm-prod-client-photos --location apac
  W r2 bucket create mm-prod-referral-cards --location apac
  W r2 bucket create mm-prod-backups --location apac
  W r2 bucket create mm-prod-call-library --location apac
  node --env-file=.env.cf-read scripts/release/check-buckets.ts production --strict
  W queues list
  ```

- [ ] **Production's YouCam key** (item 153): production holds the harness's key, as staging does, by the owner's ruling of 14 October 2026; a key of production's own replaces it with `W secret put YOUCAM_API_KEY --env production`.
- [ ] **Razorpay's settlements in Books:** the Worker's Books token made again with `ZohoBooks.banking.CREATE`, `ZohoBooks.expenses.READ` and `ZohoBooks.expenses.CREATE` added (provisioning, step 11b, point 1); `settlement.processed` on production's webhook (item 17).
- [ ] **The weekly backup** (RB, "Restoring D1", "From a weekly backup"): the key pair made and its public key set as staging's and production's `BACKUP_PUBLIC_KEY`, and `mm-prod-backups` made, on 13 October 2026. Left: the private key in the owner's password manager, and its file deleted. Production's first backup is one by hand with `backup-now.ts` just before its first release.
- [ ] **Old photographs to Infrequent Access, once production's pass the free 10 GB** (ADR 0194): R2's Infrequent Access class has no free allowance, so not before. Then a lifecycle rule on `mm-prod-client-photos` moving objects older than 90 days, and `scripts/lib/buckets.ts` taught to expect it.
- [x] **Error tracking** (RB, "The outside watchers", point 4): a Sentry project for staging and one for production, on the free plan, each DSN as that environment's `SENTRY_DSN` (17 November 2026).
- [ ] **Staging's cron heartbeat** (RB, "The outside watchers", point 1): a healthchecks.io check, its ping URL as staging's `HEARTBEAT_URL`; and Account Analytics: Read on `mm-ci-staging`, so each staging deploy reports mm-api's CPU time (provisioning, step 6).

## Weekly releases before launch

The owner's ruling of 13 October 2026: from Phase 3 of the fourth audit on, main goes to production each week, with the surfaces off (`ENABLED_SURFACES` is the public surface alone, which serves the placeholder), the providers `none` and the analytics copy off, so code and migrations go up in small steps rather than all at launch. Each release:

1. **A backup first:** `node scripts/ops/backup-now.ts --env production --public-key <file>` (RB, "Restoring D1").
2. **Rehearsed on a copy:** the migrations the release carries, applied to a database made from production's (RB, "Restoring D1", "Repairing from an earlier minute" makes the export), with `npm run check:migrations` passing.
3. **The release** through `deploy-production.yml`, then `npm run apply-triggers -- --env production`, which attaches the cron and creates the Workflows, and `check-triggers.ts production --strict`.
4. **The smoke suite** against production, and the placeholder still at `https://maneman.in/`.

The release is refused while the API's copy holds a mark on a surface production shows (`scripts/release/check-copy.ts`): the job sheet's placeholders, which ops' own lists in Settings › Job sheet replace (open point 28), hold it back from the release that switches the client or technician app on.

## 2. Proofs on staging

Each is written up in `docs/verification.md` when it passes. The payment run was what item 8 waited on before self-serve booking went on in production; the owner switched it on on 1 December 2026 without it, the first real payment standing in for it.

- [ ] **The whole payment path, once, in Razorpay's test mode** (item 91). The owner's number on staging's `MESSAGING_ALLOWLIST` (provisioning, step 7); the address typed by hand if item 54 is not fixed yet. Then, in order:
  1. Book a consultation on `/book` with a new number, giving the full address: the console's Tasks board lists the consultation asked for, and the CRM has a lead.
  2. Sign in at app-staging with the WhatsApp code.
  3. Book the consultation from the console, then close it as done in the technician app: the app offers the first fit.
  4. Take the first fit to the pay step and let the countdown run out: the slot goes back.
  5. Book again and pay: Checkout opens over the sheet and takes taps; fail once, then pay. `razorpay_events` holds `payment.failed`, `payment.authorized`, `payment.captured` and `order.paid`, each once; the hold is `booked`, and the visit is on the dispatch board; the receipt message arrives.
  6. Within the hour Books shows the client's customer and the payment.
  7. Move the fit more than 24 hours out: no payment, the same visit moved on the dispatch board, the message arrives.
  8. Move it in the app to tomorrow's first window, then move it again: the first fit's late fee, as Prices sets it, is asked for and paid. Had ops moved it there on the dispatch board instead, the second move would be free, since a move by ops keeps the client's free change (ADR 0096).
  9. Complete the fit: within five minutes the invoice is raised and **sent**, the payment applied in Books, and the app shows the tax invoice. A draft instead is a finding (ruling 46 of ADR 0025).
  10. Book and pay a service visit more than 24 hours out, then cancel it: refunded in full, and the refund reaches Books within the hour.
  11. Book and pay one for tomorrow's first window, then cancel: the payment is kept, and the app says so.
  12. Give the client a credit in the console and book a service visit: "Credit covers it"; cancel it more than 24 hours out and the credit comes back.
  13. Read every open alert (RB, "Alerts and the cron"), check Razorpay's webhook deliveries all succeeded, and list every Zoho record the run made, for item 19's clean-up.
- [x] **A restore drill** within the month before launch: the three ways back in RB, "Restoring D1", timed again on staging and written up beside the drill of 13 October 2026. Done 6 December 2026, with a Worker rollback (`docs/verification.md`).
- [ ] **A technician's writes** (item 57): one job each closed in the app as done, partial and no-show, and one reassignment, read back in the console; the done job's consumables out of their kit on the Stock page (ADR 0087).
- [ ] **The field test** (item 72) with the first technician, on their own phone: it tunes the check-in radius (item 56).
- [ ] **A try-on on a mid-range Android phone over mobile data**, and staging's `alerts` read after a day (item 91).

## 3. The site's release

**Before it:**

- [ ] The home page's material in `site/src/assets`, each block `publish: true` (items 73 to 81), and the production build looked at (`docs/site.md`, "Going live in production").
- [x] Counsel's wording of the privacy page and the terms, and the try-on's notices (settled items 44, 146, 149 and 188): approved, and the pages are counsel's documents, with the aftercare policy and the offer terms (settled item 189).
- [x] The Grievance Officer on the privacy page and the terms (settled item 51): Adwate Kumar, grievance@maneman.in.
- [ ] The analytics IDs, and the consent banner they need (item 84).
- [ ] The dedicated WhatsApp number (item 38) and `MESSAGING_ENABLED` `"true"` in production's vars (item 164): the try-on's look goes to WhatsApp only, so while it is off the try-on does not run (ADR 0104).
- [ ] Production's YouCam key and resources (section 1).
- [ ] The outside watchers (RB, "The outside watchers"): production's healthchecks.io check as its `HEARTBEAT_URL`, and an uptime monitor on `https://maneman.in/api/health`. After the release and `apply-triggers`, the check shows a ping every five minutes and `GET /api/health` a `cron_completed_at` a minute old.
- [ ] The zone's table in "The dashboards" (section 4) walked and recorded: this release is the first to need it.
- [ ] **`www.maneman.in` sent to `maneman.in`.** On 2 October 2026 `www` still reached GoDaddy's parked page through an old proxied record: 200 over http, 525 over https. In the Cloudflare dashboard, on `maneman.in`:
  1. **DNS → Records:** replace the `www` record with an `AAAA` record, name `www`, content `100::`, **Proxied**. The address is never reached: Cloudflare answers every request for `www` with the redirect.
  2. **Rules → Redirect Rules → Create rule,** named "www to maneman.in": when the request URL matches the wildcard pattern `https://www.maneman.in/*`, redirect to `https://maneman.in/${1}` with status **301** and **Preserve query string** on.
  3. **Check:** `curl -sI "https://www.maneman.in/book?from=www"` answers `301` with `location: https://maneman.in/book?from=www`, and `curl -sL -o /dev/null -w "%{url_effective}\n" http://www.maneman.in/` prints `https://maneman.in/` once Always Use HTTPS is on.

**The code**, in one pull request through CI and staging: production's `assets.directory` in `site/wrangler.jsonc` pointed at `./dist/production`, a production site build before "Deploy mm-site" in `deploy-production.yml` (`docs/site.md`, steps 4 and 5), and the analytics IDs.

**The release:**

- [ ] **Pre-flight** (RB, "Rolling back a Worker version"; RB, "Restoring D1"): `node scripts/release/release.ts current --worker <mm-api|mm-site> --env production` for each (none mid-rollout), and the D1 bookmark written down: `W d1 time-travel info maneman-prod --env production --timestamp <now>`.
- [ ] **Zoho's answers** (RB, "Checking Zoho's answers before a release"): `node --env-file=.env.books-scripts --env-file=.env.crm-scripts scripts/release/zoho-contract-probe.ts` ends with no FAIL, and its date and lines are in `docs/verification.md`.
- [ ] **Run `deploy-production.yml`** on the commit that passed staging, with the full 40-character SHA, a canary of 10% and a soak of 300 seconds (ADR 0205). At launch a 10% canary sees too few visitors for the soak to judge: tick `accept_unjudged_soak` to promote it on the smoke checks, or the release stops and rolls back. It records every Worker's version, checks the database is production's, uploads mm-api with no traffic, migrates, sends the canary its share and smokes it, soaks, promotes, then ships mm-site. A failure after the canary starts rolls every Worker back; migrations are never rolled back.
- [ ] **After it:** `npm run apply-triggers -- --env production`, then `node --env-file=.env.cf-read scripts/release/check-triggers.ts production --strict` and the bucket check again (provisioning, step 9).
- [ ] **Gurgaon opened** (ADR 0220, ADR 0326): production holds no pincode, and its India Post directory comes with the release's migrations. Load it with `node scripts/ops/load-pincode-directory.ts production`; in the console, Areas › Add pincodes by district, Haryana › Gurugram, add them to Gurgaon and serve them in All pincodes; then publish the words, which builds the site again with Gurgaon's page. Until then `/gurgaon` leads to `/areas`.
- [ ] **Proofs:** `GET https://maneman.in/api/health` answers production and the release's SHA; `npm run smoke -- --base https://maneman.in --environment production`; a consultation booked on `/book` reaches the CRM as a lead, assigned (provisioning, step 8); Web Analytics counts the first day (item 144; provisioning, step 14).

With self-serve booking off, a consultation booked on the site is a request: the person, their consent, their address and a CRM lead, which ops answer from the console's Tasks board (settled item 120).

## 4. The apps' release

**Before it:**

- [ ] The payment run of section 2 passed (item 8): for the switch-on of payments after the launch, not the launch release itself.
- [x] **The console's permissions in production** (ADRs 0109 and 0189): Access control switched on 25 October 2026, before the console had any staff or calls; `STAFF_BOOTSTRAP_ADMINS` keep you in while the list is empty. Add each person at Settings › Team › Staff with their first role as they join; roles decide what each may do (ADR 0340).
- [x] Razorpay live, for the switch-on of payments a couple of hours after the launch release: KYC, live keys, and the live webhook to `https://maneman.in/api/hooks/razorpay` with the ten events of "The dashboards" below, `settlement.processed` among them (items 5, 6 and 154; provisioning, step 11c). Done 1 December 2026: the live keys answered Razorpay's orders, payments, settlements and payment links; the owner confirmed the live webhook on that URL with the ten events; `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` set on production; `PAYMENTS_PROVIDER` `"razorpay"`, `SELF_SERVE_BOOKING` `"true"` and the live `RAZORPAY_KEY_ID` in `env.production.vars`. The first real payment and refund prove the webhook.
- [ ] The Razorpay and Zoho tables of "The dashboards" below walked on staging and production, each result recorded.
- [ ] The CA's answers, and GST on in Books with the real GSTIN, Books synced again (items 2, 3, 9, 14, 16, 17 and 26).
- [ ] Counsel's answers (items 22, 23, 40, 41, 55, 63, 69 and 148).
- [ ] The org clean of staging's records before production goes live (item 19).
- [ ] Staging off the real org from the release on: its CRM and Books switched to the stubs in the release's pull request (item 19; "The code" below).
- [ ] The owner's prices and services in production's console (items 1 and 13), after the release (step 5 of "The release" below: the console answers only once the release has switched it on); the job sheet's lists, the consumables with their costs, reorder levels and each service's use, and each kit's and the central store's opening count on the Stock page (item 28, ADR 0087).
- [ ] The texts approved (items 39, 41 and 42), and the engineering the rulings still owe (`docs/archive/implementation-plan-2026-09-27.md`).

**Provisioning** (provisioning, step 7, 11, 11a, 11b, 11c, 12 and 13):

- [ ] DNS and Access for `app.maneman.in`, `ops.maneman.in` and `tech.maneman.in`, with `mm-ci-production` on each (provisioning, step 11, points 1 and 2); `ACCESS_OPS_AUD` for the ops console (provisioning, step 11, point 3).
- [x] Turnstile for the apps' logins: the `mm-production` widget lists `maneman.in`, which covers `app.maneman.in` and `tech.maneman.in` (confirmed 18 November 2026; `docs/turnstile.md`).
- [ ] Books: its client and secrets, `check-books-setup.ts --env production`, the provider `zoho`, the hosts and `ZOHO_BOOKS_ORG_ID`, and Razorpay Clearing, the bank and the fee's accounts in its vars, the same as staging's, as both use one Books (provisioning, step 11b, points 1 to 6).
- [ ] The rest of production's secrets, each before the release that needs it (provisioning, step 7): `OTP_PEPPER` (`openssl rand -hex 32`; set in production, where every booking from the site and `/try` prove their numbers with it, so the Worker refuses to start without it, ADR 0285), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `EVOLUTION_WEBHOOK_TOKEN`, and `GOOGLE_MAPS_API_KEY` once production has its own restricted key (provisioning, step 13). A required secret left empty stops every request, so check `GET /api/health` after each.
- [ ] Bootstrap `mm-ops-production` and `mm-tech-production`, and add both to `mm-ci-production` (provisioning, step 11, point 6; provisioning, step 6).

**The code**, in one pull request with the site's (the owner's ruling of 19 November 2026): `ENABLED_SURFACES.production` gains the three surfaces, `env.production.routes` their `/api/*` routes, and each app's `wrangler.jsonc` its production route (provisioning, step 11, point 4); `env.production.vars` set `BOOKS_PROVIDER` on, WhatsApp on through MSG91 and `CONVERSIONS_FROM` to the launch day; `BOOKS_ITEM_PUSH` moved from staging to production (provisioning, step 11b, point 7); and `env.staging.vars` set `CRM_PROVIDER` and `BOOKS_PROVIDER` to `"stub"`, so staging writes nothing more into the real org (item 19). Payments stay off at launch (the owner, 24 November 2026: Razorpay gives live keys only once the site is live): `PAYMENTS_PROVIDER` `"none"`, `SELF_SERVE_BOOKING` `"false"` and `SELF_SERVE_CONSULTATIONS` `"true"`, so clients book the free consultation themselves; a small pull request switches payments and paid booking on with the live key. Staging keeps `TURNSTILE_ACCEPT_TEST_TOKEN` `"true"` (the owner, 25 November 2026, in place of the readiness ruling of 12 October): its browser suites send the test token, and staging is behind Access. No paid visit is booked, by ops either, until Razorpay is live, a couple of hours after the launch (the owner, 25 November 2026). The pull request adds an hourly watch of production like staging's (`watch-production.yml`), which also fails when a release is left part-way, its new version on only some of the traffic (the owner's rulings on the readiness review, 12 October 2026). To test a Zoho change on staging later, a pull request switches the one it needs back to `"zoho"`, and another back to `"stub"` once it is tested; `scripts/staging/staging-records.ts` then deletes what the test wrote.

**The release**, once the owner says go, in this order:

1. **The apps' routes, first,** once the pull request has merged, so the release's own smoke of those hosts reaches mm-api; without them it fails and rolls everything back. The routes alone: mm-api's cron, consumers and Workflows wait for step 3, since the code serving now has no handler for them (ADR 0010).
   - `npm run apply-triggers -- --env production --worker mm-app --worker mm-ops --worker mm-tech` (never `W deploy`, provisioning, step 11, point 5).
   - mm-api's three, by hand: Cloudflare dashboard, Workers & Pages, `mm-api-production`, Settings, Domains & Routes, Add, Route: `app.maneman.in/api/*`, `ops.maneman.in/api/*` and `tech.maneman.in/api/*`, zone `maneman.in`.
   - Until the release, the code serving now answers there, behind Access.
2. **The release** as the site's. Its smokes before mm-site ships check mm-api alone (`--api-only`): the site then is still the placeholder.
3. `npm run apply-triggers -- --env production` again, then `node --env-file=.env.cf-read scripts/release/check-triggers.ts production --strict`.
4. **MSG91's two webhooks** moved to `https://maneman.in/api/hooks/msg91` once it answers 401 without the token: one number feeds one host, so until then STOP, Care's replies and the delivery ticks reach staging.
5. **The owner's live proof, behind Access** (below), once the business is set up in the production console (Gurgaon's pincodes, prices, a trained technician and stock: the tracker's L3), then **open the doors** (below) straight after: `/book`'s sign-in sends the client to `app.maneman.in`.
6. **Staging's Zoho secrets deleted** (`ZOHO_*` and `ZOHO_BOOKS_*`), so a pull request switching staging back to `"zoho"` cannot write into the live org with them.

**The owner's live proof, behind Access:** book a free consultation on `maneman.in/book` from your own phone, with the WhatsApp code and the confirmation from the business number; see it on the console's dispatch board, and on the technician's schedule once it is allotted: for today, at once; for a later day, at the city's evening lock (6 pm the day before, ADR 0290), so after 6 pm, book it for tomorrow to see it the same day; sign in to the app with it. Then set a price in the console and see no `books_item` alert an hour later. The first real payment and refund are proved when Razorpay is switched on (the tracker's PR8), as this proof was before payments stayed off at launch.

**Open the doors:** delete the Access applications for `app.maneman.in` and `tech.maneman.in`; the ops console stays behind Access. Read the open alerts after the first day (RB, "Alerts and the cron").

**The reporting copy** (ADR 0146, ADR 0196): production's `ANALYTICS_PROVIDER` is `none` until this release, so the copy the owner is looking at in Supabase's `analytics` schema stays. Once the owner says they are done with it, empty it, set `ANALYTICS_PROVIDER` to `supabase` in `env.production.vars`, and release; from then production copies each night at 3 am India time, as the `AnalyticsCopy` Workflow, which `apply-triggers` creates. Its writer login, Hyperdrive config `mm-analytics` and `ANALYTICS_CLIENT_KEY` were set on 12 October 2026, and `analytics.load_rows` made on 13 October. The morning after its first night with real activity (`select max(ended_at) from analytics.load_run` and a count of `analytics.fact_visit`), point Zoho's views at it with `npm run warehouse:migrate`, which applies `warehouse/migrations/0002_reporting_on_the_copy.sql`. It needs `WAREHOUSE_ADMIN_URL` in `.env.analytics-supabase`: the postgres login's session pooler string from Supabase's Connect panel. The schema made by hand is recorded as the first migration: on 15 October 2026 `npm run warehouse:check` found it is what `0001_analytics_schema` makes, `npm run warehouse:migrate -- --mark-applied 0001_analytics_schema` marked it, and `--pending` lists only `0002`. Zoho's 05:00 import then brings the real figures. To point the views back at `sample`, run `0002`'s statements in the Supabase SQL editor with `sample` for `analytics`.

### The dashboards

These settings live only in each vendor's dashboard, where no test can read them. Walk each table, change what differs, and write the date you saw the expected value. Where a row says what was seen on 2 October 2026, that is what has to change.

**The zone, `maneman.in`.** One zone serves staging and production, so it is walked once, in the Cloudflare dashboard.

| Setting               | Where                                                         | Expected                                                                                                                                                                       | Checked |
| --------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Always Use HTTPS      | SSL/TLS → Edge Certificates                                   | On. Off on 2 October 2026: `http://maneman.in/` answered 200                                                                                                                   |         |
| Minimum TLS version   | SSL/TLS → Edge Certificates                                   | TLS 1.2. Lower on 2 October 2026: a TLS 1.1 handshake was accepted                                                                                                             |         |
| Bot Fight Mode        | Security → Settings                                           | Off (ADR 0025, item 12)                                                                                                                                                        |         |
| JavaScript detections | Security → Settings                                           | Off (item 111; provisioning, step 14, point 1). Every page still carried its script on 2 October 2026                                                                          |         |
| Web Analytics         | Web Analytics → `maneman.in` → Manage site → Advanced options | The beacon on `maneman.in` and `staging.maneman.in` only: a Disable rule for each app, ops and technician host of both environments (item 144; provisioning, step 14, point 2) |         |
| `www.maneman.in`      | DNS, and Rules → Redirect Rules                               | A proxied `www` record and the 301 to `https://maneman.in/` (section 3)                                                                                                        |         |

**Razorpay.** Staging uses test mode and production live mode, and each mode keeps its own settings. provisioning, step 11c has the webhook's steps.

| Setting                  | Expected                                                                                                                                                                                                                                               | Staging (test) | Production (live) |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- | ----------------- |
| The name a client sees   | "Mane Man", on Checkout and on a payment link's page. In test mode on 2 October 2026, a link's page read "Payment Request from ADWATE KUMAR"                                                                                                           |                |                   |
| Checkout's font          | Inter: of the fonts Razorpay offers, the nearest to the apps' Instrument Sans                                                                                                                                                                          |
| Logo and colour          | The Mane Man mark, navy on white, `https://maneman.in/logo-512.png`, and the ink navy `#16233a`                                                                                                                                                        |                |                   |
| The webhook              | Active, on `https://staging.maneman.in/api/hooks/razorpay` or `https://maneman.in/api/hooks/razorpay`, with that environment's `RAZORPAY_WEBHOOK_SECRET`                                                                                               |                |                   |
| Its events               | These ten and no others: `order.paid`, `payment.authorized`, `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`, `refund.failed`, `refund.speed_changed`, `payment_link.paid` and, in production alone, `settlement.processed` |                |                   |
| Its alert e-mail         | An inbox someone reads every day: Razorpay writes there when the webhook fails                                                                                                                                                                         |                |                   |
| Payment capture          | Automatic (item 154)                                                                                                                                                                                                                                   |                |                   |
| Payment links            | Enabled (item 166)                                                                                                                                                                                                                                     |                |                   |
| Two-factor sign-in       | On for everyone who signs in, and nobody on the team who does not need the dashboard                                                                                                                                                                   |                |                   |
| Disputes and chargebacks | One person, named here, reads Razorpay's dispute e-mails and answers each before its deadline                                                                                                                                                          |                |                   |

**Zoho Books and the CRM.** Staging and production share one org, so it is walked once; only the refund accounts differ.

| Setting                 | Expected                                                                                                                                                                                                                                                                                                           | Checked          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| Books: "MM person ID"   | A custom field on customers: Text, unique, API name `cf_mm_person_id`                                                                                                                                                                                                                                              | 2 October 2026   |
| Books: items            | One service item for each service on sale in the console, under the console's name and at the price book's price. Each is made and priced from the console; none is made by hand                                                                                                                                   |                  |
| Books: discounts        | At line-item level, before tax (item 181; provisioning, step 11b, point 8)                                                                                                                                                                                                                                         |                  |
| Books: Razorpay's money | "Razorpay Clearing", a payment clearing account, as `BOOKS_REFUND_ACCOUNT_ID`; the company's bank account as `BOOKS_BANK_ACCOUNT_ID` and "Bank Fees and Charges" as `BOOKS_GATEWAY_FEES_ACCOUNT_ID`, in production alone; Razorpay Clearing in both (items 10 and 17; provisioning, step 11b, point 6)             |                  |
| Books: payment mode     | "Razorpay", under which every payment and refund is recorded                                                                                                                                                                                                                                                       |                  |
| Books: GST              | On: GSTIN 07AAVCM6347C1Z5, Delhi, in Books and as `BOOKS_GSTIN` and `BOOKS_GST_STATE` (ADR 0274). Each visit carries its own code (ADR 0415); service visits' prices at 5%, below (item 2). Razorpay's GSTIN, 29AANCR6717K1ZN in Karnataka, is in production's `BOOKS_GATEWAY_GSTIN` and `BOOKS_GATEWAY_GST_STATE` | 18 November 2026 |
| Books: receipts         | The payment receipt template prints "Advance" where it printed "Over payment" (item 9)                                                                                                                                                                                                                             | 5 October 2026   |
| Books: organisation     | Its address and state (07 Delhi or 06 Haryana, not Maharashtra's code), logo and e-mail are the business's own (item 3)                                                                                                                                                                                            |                  |
| Books and the CRM       | Books' Zoho CRM integration: two-way, Contacts only, transaction sync off, duplicates "Skip", and "MM person ID" mapped to a CRM Contacts field. Leads stay Leads (ADR 0110)                                                                                                                                       |                  |
| The CRM's fields        | `setup-crm.ts --check` finds nothing missing, and `check-zoho-setup.ts` passes (item 34; provisioning, step 8)                                                                                                                                                                                                     |                  |
| The CRM's workflow rule | One rule: contact consent becoming true assigns an owner, and nothing fires for "Try-on — delivery only" (item 35; provisioning, step 8)                                                                                                                                                                           |                  |

### Service visits at 5% GST, with the release that brings their code

The code is written on Books' items within hours of the deploy; the rate is each price's own, and a new price starts the next
day at the earliest (ADR 0415). So:

1. Before the day: Settings > Discount codes, the codes in rupees that cover service visits. Each takes less off at 5%, so
   the owner decides first whether its figure goes up: Rs. 500 takes off what Rs. 562 will.
2. The day before the deploy, in the console, from the next day, at the amount each has now and GST 5: the standard service
   visit, each package's (Settings > Prices > Packages), and each city's own (Settings > Business > Cities, City prices).
   Each then reads "incl. 5% GST" beside its day.
3. After the deploy: "Service, your own patch" (Settings > Prices > Services and fees), which starts on the standard visit's
   rate of that day; set it at 5% too where it is not.
4. The next hour's `books_items` check, and those after it, five items at a time: no alert, and in Books the service items
   under 999721 and the others under 67042090.
5. The first service visit invoiced reads 5% (2.5 and 2.5 in Delhi, IGST 5 elsewhere) and comes to what the client paid.

### The timed WhatsApp flows, with the release that brings the engine

The engine enters only what is recorded after its migration runs (ADR 0439), and the senders before it are gone. A client
part-way, or with a visit already booked, gets no reminder, check-in or nudge until placed, so on the day of the release:

- [ ] Straight after the deploy, and before 6 pm: find them and place them, a flow and a wait at a time (RB, "Placing
      people in a timed flow"). Visits of tomorrow first, as their reminder goes that evening.
- [ ] The same query again: it answers with nobody left who should be placed.
- [ ] Weekly from then on, as the runbook says, until every visit booked before the release has passed or been cancelled.

### Frappe HR, on the owner's go

- [ ] Production's secrets: `node --env-file=.env.frappe scripts/ops/put-frappe-secrets.ts --env production`
      (docs/provisioning.md, step 16).
- [x] `HR_PROVIDER` `frappe` and `FRAPPE_TEST_EMPLOYEES_ONLY` `false` in `wrangler.jsonc`'s production vars.
- [ ] Production's webhooks: the setup script with `--production-hook https://maneman.in/api/hooks/frappe`, for every
      employee but the Test ones.
- [ ] Each real technician in Frappe, Console role Technician, with the mobile number they sign in with: the first
      pass links them to the console's technician of that number.
- [x] Books' refresh token made again with payroll's scopes (docs/provisioning.md, step 11b, point 1), in
      `.env.books-staging`: the org's one Self Client serves both.
- [ ] Production's `ZOHO_BOOKS_REFRESH_TOKEN` set from it with the release's secrets, beside Frappe's: production's
      Worker takes no secret change while its newest uploaded version is not the one serving.
- [x] `ZOHO_EXPENSE_ORG_ID` and `ZOHO_EXPENSE_ACCOUNT_ID` in production's vars (step 16, point 7).
- [x] The shared Frappe key settled: accepted and recorded (ADR 0339).

## Rolling back

The release rolls every Worker back by itself when a check fails after the canary starts. By hand: `node scripts/release/release.ts restore --env production --message "rollback: <reason>" --to mm-api=<id> …` with the versions the release recorded, then the smoke again (RB, "Rolling back a Worker version"). Migrations are never rolled back; the first release carries every migration since 0004, so a rollback to 268eaa4 runs old code on the new schema, and D1's time travel to the bookmark is the way back for the data (RB, "Restoring D1").
