# The owner's words

What the owner's words in an ask turned out to mean, and where each lives in the code. `/ask` reads this first. A row is
added when the owner corrects a reading or uses a word that is not here. The repo's own words are in `docs/glossary.md`;
this page maps the owner's words onto them.

| The owner's words                         | What the owner meant                                                                                                        | Where                                                                |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| consultation                              | The free first visit, shown as "Consultation" ("Consultation and fit" for the one visit)                                    | `docs/glossary.md`; `apps/app/src/content/booking.ts`                |
| patch, hair system, system, piece         | Always "hair patch" in anything a person reads                                                                              | `docs/glossary.md`; `test/node/architecture/client-glossary.test.ts` |
| own patch clients, servicing-only clients | Clients who wear a hair patch they did not buy from us and come to us for its service                                       | `src/domain/booking/own-patch-from-form.ts`                          |
| People (on campaign links)                | The people whose first contact came through that link, by name, each opening their record                                   | `apps/ops/src/campaign-links/`                                       |
| cohorts tab                               | Growth › Cohorts: the "Not booked yet" and "From PostHog" tables, not the Funnel page's cohort table or Settings            | `apps/ops/src/cohorts/`                                              |
| time ranges (on the cohorts tables)       | A range that counts people by when they joined                                                                              | `packages/ui/TableTools.tsx`                                         |
| campaign link sync to Google/Meta         | Ad spend pulled into links, at campaign and ad level, every channel, on a new Marketing page                                | `apps/ops/src/campaign-links/`, `apps/ops/src/spend/`                |
| the dashboard in Duet                     | The "Mane Man paid marketing, daily" page Claude keeps for the owner (not contradicted when named; confirm when it matters) | Outside the repo                                                     |
| partial payment links                     | An advance at the consultation, a percentage of the first fit's price set by ops; the first fit charges the rest            | `src/domain/money/pay-links.ts`                                      |
| ops setting                               | A rule ops change in Settings, with a value per type where the owner says so                                                | `apps/ops/src/settings/`                                             |
| care cards                                | A printed card the technician hands over at the first fit, the same for everyone, with a QR code to the aftercare page      | `site/src/pages/aftercare.astro`                                     |
| new website photos                        | Only the photos the owner supplies that time; nothing else on the site changes                                              | `site/src/content/site/media.ts`                                     |
| replace the back view                     | Names the slot on the home page, not what the new photo shows                                                               | `site/src/content/site/media.ts`                                     |
| hosting                                   | Hosting ancillary services so technicians travel less                                                                       | Technician app                                                       |
| the agent                                 | The owner's Antigravity coding agent, not a Claude session; ask which agent when it matters                                 | Outside the repo                                                     |
