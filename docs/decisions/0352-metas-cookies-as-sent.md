# 0352. Meta's cookies when sent, and what Google Ads imports

- Status: accepted, on the owner's ruling of 2 December 2026
- Amends [0288](0288-attribution-and-conversions.md) on when a touch reads Meta's cookies (point 1) and what Google Ads
  imports from GA4 (point 14)
- Date: 2026-12-02
- Topic: Platform

## Context

A touch carries Meta's browser cookies, `_fbp` and `_fbc` (0288, point 1), so the Conversions API can match a lead to
the visitor the Pixel saw. The site read them once, as each page was first read, before the analytics tags run: the
Pixel sets `_fbp` once it has loaded, after that, so a visitor's first landing never had it, and /book sent the kept
landing, as it was read, with the lead. Production's first 76 touches (1–2 December 2026) carried no `_fbp`, and a
lead sent on staging from a page whose cookies were set after it was read carried neither (e2e/site-staging/lead.e2e.ts).
Meta still matched by the hashed number and the click cookie the server builds from `fbclid`, with less to go on.

Separately, the owner set up Google Ads' imports from GA4 on 2 December 2026, where 0288 point 14 had `generate_lead`
alone imported.

## Decision

1. **A landing report reads Meta's cookies again as it goes**, and every form that sends where its visitor came from
   reads them as it is sent: /book's first step, its booking and its waitlist, and the try-on's gate
   (`readAttribution`, `site/src/lib/visit.ts`). A cookie the browser holds then replaces the one the landing was read
   with, and one it no longer holds leaves the landing's own (`withMetaCookies`, `site/src/lib/attribution.ts`).
2. Nothing else changes for the cookies: the API still drops both for a visitor who declined (0288, point 13).
3. **Google Ads imports two of GA4's key events** (owner, 2 December 2026): `generate_lead` as a secondary conversion
   (action 7926042669) and `call_click` as a primary one (action 7926045252), in both properties as key events. The
   owner manages Google Ads' conversion actions and which of them it bids on; the site still carries no Ads tag.

## Consequences

- A lead's touch carries the Pixel's `_fbp` from the first form sent, and Meta's later conversions of the client read it.
- A landing reported before the Pixel had loaded still has none; the lead that follows does.
- Tests: `test/dom/site-visit.test.ts` ("Meta's cookies"), `test/worker/attribution/touches.test.ts` (the lead's touch
  keeps `_fbp`, and Meta's Lead carries it as `fbp`), `e2e/site-staging/lead.e2e.ts` (by hand, against staging).
