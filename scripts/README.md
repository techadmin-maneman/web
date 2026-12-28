# scripts/

Every script is run from the repository root with `node` (Node 24 runs TypeScript as it is). The shared code is in
`lib/`, and each script's header says how to run it. **Writes** means the script changes something outside the
checkout: a database, an org, Cloudflare or GitHub. A script that reads a secrets file never prints a secret.

| Folder      | Who runs it, and when                                                                      |
| ----------- | ------------------------------------------------------------------------------------------ |
| `dev/`      | a developer, on a laptop, against the local stack (`docs/getting-started.md`)              |
| `build/`    | a developer or CI: builds, and the files generated from the code                           |
| `ci/`       | CI, on every pull request and push (`.github/workflows/ci.yml`)                            |
| `release/`  | the deploy workflows, and the checks before a release, against an environment              |
| `staging/`  | a person, by hand: proofs on staging and in the owner's Zoho org, which write test records |
| `ops/`      | a person, by hand: an environment's setup and its data                                     |
| `fidelity/` | a developer: each screen beside its board (`docs/fidelity-method.md`)                      |

## dev/

| Script               | What it does                                                                                                                  | Run as                                                      | Writes                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------- |
| `dev-all.ts`         | the whole local stack: mm-api, the site and the three apps on their hosts                                                     | `npm run dev:all`                                           | the local database                           |
| `dev-api.ts`         | mm-api alone, as `dev:all` starts it                                                                                          | `npm run dev`                                               | the local database                           |
| `e2e-videos.ts`      | every browser test recorded, for an audit: videos/ by client, technician and staff department                                 | `npm run e2e:videos`                                        | `videos/`                                    |
| `ensure-dev-vars.ts` | creates `.dev.vars` from `.dev.vars.example` when it is missing                                                               | `dev:all`, and CI                                           | `.dev.vars`                                  |
| `planner-workers.ts` | the planner's background workers: starts `/pr` headless in a worktree, again after a hand-over, and says what needs the owner | `/master` (`docs/planner/README.md`)                        | `.handoff-logs/`, `HANDOFF.md`'s Status line |
| `local.ts`           | the cron, Razorpay's webhook, a technician's close and a client's WhatsApp message, locally                                   | `npm run tick`, `pay:local`, `close:local`, `message:local` | the local database                           |
| `seed-local.ts`      | enough of the story to click through, with a supplier, an order and two chats (`seed-stock-and-care.ts`)                      | `npm run db:seed:local`                                     | the local database                           |
| `serve-*.ts`         | serves a built site or app as its Worker does, `/api/*` passed to mm-api                                                      | `dev:all`, and the browser tests                            | no                                           |
| `timelapse.ts`       | six months of the business on a fresh database, on ports of its own (`e2e/timelapse/`)                                        | `node scripts/dev/timelapse.ts`                             | the local database                           |

## build/

| Script                                          | What it does                                                                | Run as                   | Writes                                |
| ----------------------------------------------- | --------------------------------------------------------------------------- | ------------------------ | ------------------------------------- |
| `app-vite-config.ts`                            | what the three apps' Vite builds share, which each app's config calls       | each app's Vite config   | no                                    |
| `build.ts`                                      | the site and each app for every environment, then each Worker's dry run     | `npm run build`          | `dist/`                               |
| `build-site.ts`                                 | the public site for one environment                                         | `npm run build:site`     | `site/dist/`                          |
| `coming-soon.ts`                                | production's coming-soon page, until the site goes live there               | `build-site.ts`          | `site/dist/production`                |
| `build-app.ts`, `build-ops.ts`, `build-tech.ts` | one app for one environment, with its budgets                               | `npm run build:<app>`    | `apps/<app>/dist/`                    |
| `dist-hash.ts`                                  | proves a change leaves every site build byte for byte the same              | by hand                  | a hashes file                         |
| `export-texts.ts`                               | the texts file the owner marks up                                           | `npm run texts:export`   | the texts file                        |
| `generate-adr-index.ts`                         | `docs/decisions/README.md`                                                  | `npm run adr-index`      | the index                             |
| `generate-openapi.ts`                           | each surface's OpenAPI document and its Markdown twin                       | `npm run openapi`        | `docs/openapi*.json`, `docs/api-*.md` |
| `generate-schema-doc.ts`                        | `docs/schema.md`, from the migrations                                       | `npm run schema`         | `docs/schema.md`                      |
| `generate-settings-doc.ts`                      | `docs/settings.md`, every setting and where it lives                        | `npm run settings`       | `docs/settings.md`                    |
| `generate-upkeep-sql.ts`                        | the SQL the seeds run after the visits they write, from the domain's upkeep | `npm run upkeep-sql`     | `scripts/lib/every-visit-upkeep.ts`   |
| `hindi-columns.ts`                              | the technician app's Hindi written as columns, which compress to less       | the technician's build   | none                                  |
| `icons-apart.ts`                                | the icon table read shape by shape, so an app keeps only those it draws     | each surface's build     | none                                  |
| `library-build.ts`                              | the library's page, `/_kit`, a build of its own beside a local one          | each surface's build     | `_kit.html` and `_kit/` in its `dist` |
| `make-brand.ts`                                 | every drawing of the logo, from the owner's kit in `design/brand/kit`       | by hand                  | `design/brand/`, `marks.ts`           |
| `make-care-card.ts`                             | the printed care card, A6, from `care-card-words.ts`                        | by hand                  | the PDF and the mark of its words     |
| `make-house-card.ts`                            | the house referral card                                                     | by hand                  | the image                             |
| `rules-alias.ts`                                | `@rules/`, the front ends' way into the backend's shared rules              | each bundler's config    | no                                    |
| `subset-fonts.ts`                               | the rupee sign cut out of EB Garamond                                       | `npm run fonts`          | the font file                         |
| `generate-words.ts`                             | The Words page's lines, and what the call library says of the site          | `npm run words`          | `words.json`, `library.json`          |
| `words-reviewed.ts`                             | marks every Words line reviewed in its wording now, after a copy review     | `npm run words:reviewed` | `src/config/words-reviewed.json`      |

## ci/

| Script                      | What it does                                                                                                                       | Run by                                          | Writes |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------ |
| `already-checked.ts`        | which checks these very files already passed                                                                                       | `ci.yml`                                        | no     |
| `apply-ruleset.ts`          | sets main's branch rules on GitHub: a pull request, the named checks on a head that holds all of main, no one past them            | by hand, an admin                               | GitHub |
| `audit.ts`                  | `npm audit`, with the reviewed allowlist, and the production dependencies with none                                                | `npm run audit`, CI                             | no     |
| `auto-merge.ts`             | merges a pull request that passed and should merge itself                                                                          | `auto-merge.yml`                                | GitHub |
| `production-pages.ts`       | production's built pages opened in Chromium from a local server, failing on an error                                               | `npm run build` first                           | no     |
| `site-production-gate.ts`   | the production site built as it will go live: refused only on what waits for approval, or built with none of the design's material | CI's build job                                  | no     |
| `check-migrations.ts`       | the migrations against the rules in `lib/migration-check.ts`                                                                       | `npm run check:migrations`                      | no     |
| `check-open-points.ts`      | `docs/open-points.md` and every citation of a point                                                                                | `npm run check:open-points`                     | no     |
| `check-wrangler-config.ts`  | every environment redeclares its bindings, within the limits                                                                       | `npm run check:config`, `ci.yml`                | no     |
| `ci-gate.ts`                | fails the gate job unless every job it waits on passed                                                                             | `ci.yml`                                        | no     |
| `ci-health.ts`              | how long CI took over the last days, how often it ended red, and which jobs are flaky                                              | `ci-health.yml`                                 | no     |
| `local-database.ts`         | the local D1 the browser tests start from, made with one D1 kept open; `--check` holds it to wrangler's own apply                  | `local-d1`, CI's smoke job                      | a D1   |
| `lighthouse.ts`             | Lighthouse on the built site and the client app                                                                                    | `npm run lighthouse`, CI                        | no     |
| `lint.ts`                   | ESLint in six runs, so that none holds more types than CI's 6 GB                                                                   | `npm run lint`, CI                              | no     |
| `old-code-on-new-schema.ts` | the deployed code's Worker tests against the new migrations                                                                        | `ci.yml`                                        | no     |
| `kit-pictures.ts`           | the library page's pictures, in CI's own image, against those kept in `docs/fidelity/kit/`, or written again                       | `npm run kit:check`, `npm run kit:pictures`, CI | no     |
| `playwright-image.ts`       | each job's Playwright image is pinned by its digest and is the version the lockfile installs                                       | CI's build and browser jobs                     | no     |
| `pr-size.ts`                | warns when a pull request changes more by hand than one review reads well                                                          | `ci.yml`                                        | no     |

## release/

| Script                     | What it does                                                                          | Run by, with                                                          | Writes                           |
| -------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------- |
| `release.ts`               | uploads, deploys and restores Worker versions                                         | the deploy workflows                                                  | Cloudflare                       |
| `sentry-maps.ts`           | uploads each deploy's source maps to Sentry, then deletes the apps' from their builds | the deploy workflows                                                  | Sentry, the apps' builds         |
| `mark-database.ts`         | writes the database's identity row, and checks it                                     | the deploy workflows, `npm run db:local`                              | the database                     |
| `apply-triggers.ts`        | attaches each Worker's routes, crons and queue consumers                              | `npm run apply-triggers`                                              | Cloudflare                       |
| `check-triggers.ts`        | the triggers Cloudflare has attached, against the config                              | the deploy workflows                                                  | no                               |
| `check-buckets.ts`         | every R2 bucket an environment binds exists                                           | `deploy-staging.yml`                                                  | no                               |
| `check-copy.ts`            | refuses a production release while copy waits for the owner's wording                 | `deploy-production.yml`                                               | no                               |
| `smoke.ts`, `smoke-csp.ts` | an environment's routes, versions and content security policy, once deployed          | `npm run smoke`, `smoke:csp`                                          | no                               |
| `money-path.ts`            | a client holds a window on staging, starts its payment and lets it go, nightly        | `watch-money-path.yml`, `npm run watch:money-path`                    | a test client's session and hold |
| `soak.ts`                  | judges the production canary on real requests; failing rolls the release back         | `deploy-production.yml`                                               | no                               |
| `verify-ci-token.ts`       | an environment's CI secrets have the access the runbook gives them                    | `verify-ci-secrets.yml`, `.env.ci-<env>`                              | no                               |
| `restore-carry.ts`         | the carry-back file of a whole-database restore                                       | by hand (`docs/runbook.md`)                                           | a SQL file                       |
| `check-books-setup.ts`     | the Books org is set up as invoices need                                              | by hand before a release, `.env.books-scripts`                        | no                               |
| `zoho-contract-probe.ts`   | Zoho still answers as the adapters read it                                            | by hand before a release, `.env.books-scripts` and `.env.crm-scripts` | with `--record`, test fixtures   |

## staging/

Each writes **test records**, named "Staging test", on staging or in the owner's real Zoho org.

| Script                      | What it does                                                                                     | With                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `staging-lead.ts`           | books one test consultation through the real API                                                 | `staging-lead.yml`                          |
| `staging-tryon.ts`          | one try-on through the real API                                                                  | `.env.staging-access`                       |
| `youcam-probe.ts`           | every look on one photograph, through the real adapter: the time and units each                  | a file holding `YOUCAM_API_KEY`             |
| `load-test-leads.ts`        | M4's load test: 50 bookings at once, and no duplicates                                           | `.env.staging-access`                       |
| `seed-technician-tester.ts` | a technician a real person signs in as, and their jobs; `--clear` takes them out                 | wrangler's login                            |
| `books-proof.ts`            | a customer, an invoice and a payment in Books, then deleted                                      | `.env.books-scripts`                        |
| `staging-records.ts`        | lists what staging wrote into the org; `--delete <file>` deletes what the owner kept on the list | `.env.books-scripts` and `.env.crm-scripts` |

## ops/

| Script                       | What it does                                                                                                                                                                                            | With                                                                 | Writes                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| `import-pincodes.ts`         | loads the pincode list into an environment's database                                                                                                                                                   | the environment's name                                               | the database                                   |
| `fetch-pincode-directory.ts` | India Post's pincodes for all of India from data.gov.in, one row a pincode; `--state NAME` for one state                                                                                                | `--env-file=.env.data-gov`                                           | `data/pincodes/india-pincodes.csv` and `.date` |
| `load-pincode-directory.ts`  | loads India Post's pincodes into an environment's `pincode_directory`, replacing each pincode's row                                                                                                     | the environment's name; wrangler signed in                           | the database                                   |
| `import-referrals.ts`        | back-fills the referrals ops logged before January                                                                                                                                                      | the environment's name, `--file <path>`                              | the database                                   |
| `setup-crm.ts`               | the CRM fields and pick-list values the sync writes; `--check` only reads                                                                                                                               | `.env.crm-scripts`                                                   | the CRM, without `--check`                     |
| `place-in-flow.ts`           | puts people part-way from before the flow engine into a timed flow, at a wait                                                                                                                           | the runbook, "Placing people in a timed flow"                        | the database, only with `--apply`              |
| `put-frappe-secrets.ts`      | the Worker's Frappe HR secrets in one environment, each to wrangler on its standard input                                                                                                               | `.env.frappe`, `.env.frappe-worker`                                  | the Worker's secrets                           |
| `setup-frappe.ts`            | the Frappe HR site's structure, leave, holidays, salary and settings (`docs/hr/frappe-hr-design.md`); `--check` only reads                                                                              | `.env.frappe`                                                        | the Frappe HR site, without `--check`          |
| `check-zoho-setup.ts`        | the CRM org is set up as the sync expects                                                                                                                                                               | `.env.crm-scripts`                                                   | no                                             |
| `backup-keys.ts`             | the key pair the weekly backup is encrypted to: prints the public key, writes the private one                                                                                                           | `--private <file>`                                                   | the file                                       |
| `backup-now.ts`              | a backup written now by the weekly job's own code, under today's date                                                                                                                                   | `--env`, `--public-key <file>`; wrangler signed in                   | the backups bucket                             |
| `restore-backup.ts`          | a weekly backup downloaded and decrypted into SQL                                                                                                                                                       | `--env`, `--date`, `--key`, `--out`; wrangler signed in              | the SQL file                                   |
| `whatsapp-templates.ts`      | each WhatsApp template as it is submitted to MSG91; `--submit` sends those MSG91 lacks for approval, `--status` lists their states                                                                      | `--env-file=.env.msg91` for `--submit` and `--status`                | MSG91, with `--submit`                         |
| `whatsapp-forms.ts`          | our forms inside WhatsApp, booking and the try-on (`--form`): a form's file (`--print`), our public key given to WhatsApp (`--key`), an environment's forms made (`--make`) and published (`--publish`) | `--env-file=.env.whatsapp-forms`, but for `--print`                  | WhatsApp, but for `--print`                    |
| `cpu-report.ts`              | mm-api's CPU time over the last day                                                                                                                                                                     | `deploy-staging.yml`, `.env.cf-read`                                 | no                                             |
| `table-sizes.ts`             | each table's rows in an environment's database, the largest first                                                                                                                                       | `--env`, `--top`; wrangler signed in                                 | no                                             |
| `cost-model.ts`              | a city's month costed from the vendors' prices in `data/cost-model.json`                                                                                                                                | `--visits`, `--leads`, `--renders`, `--seats`, `--share`, `--bridge` | no                                             |
| `analytics-first-run.ts`     | one of every record copied into the reporting copy twice, read back through Zoho's login, then taken out                                                                                                | `.env.analytics-supabase`                                            | the reporting copy, then empties it            |
| `warehouse-migrate.ts`       | the reporting copy's migrations (`warehouse/migrations`) it has not had; `--mark-applied <name>` for a schema made by hand, once it matches; `--pending` lists them                                     | `.env.analytics-supabase` (`WAREHOUSE_ADMIN_URL`)                    | the reporting copy's schema                    |
| `warehouse-check.ts`         | whether the reporting copy's schema is what its migrations make                                                                                                                                         | `.env.analytics-supabase`                                            | no                                             |
| `usage-actions.ts`           | the named actions Care and Growth pick from (`src/config/usage-actions.ts`) and the project's capture settings, as they would be written to PostHog; `--apply` writes them                              | `--env-file=.env.posthog`, the setup key                             | PostHog, with `--apply`                        |

The sample values `whatsapp-templates.ts` gives WhatsApp's reviewers are in `src/domain/messages/template-samples.ts`.

## fidelity/

`fidelity.ts` is the harness for the public site, and `fidelity-refer.ts` shoots the referral landing beside its
boards into `docs/fidelity/` (`npm run fidelity:refer`). They write only those images. The client and technician apps' pairs against
Phase 2's boards were retired once each app was rebuilt to its redesign's prototype (`docs/fidelity-method.md`).
`site-boards.ts` opens the site redesign's boards for `fidelity.ts` and `fidelity-refer.ts`, and walks `/book`'s and
the try-on's boards to each of their states as a visitor would.
