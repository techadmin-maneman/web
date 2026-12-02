# 0352. Meta's cookies, as the browser holds them when sent

- Status: accepted, on the owner's ruling of 2 December 2026
- Amends [0288](0288-attribution-and-conversions.md) on when a touch reads Meta's cookies
- Date: 2026-12-02
- Topic: Platform

## Context

A touch carries Meta's browser cookies, `_fbp` and `_fbc` (0288, point 1), so the Conversions API can match a lead to
the visitor the Pixel saw. The site read them once, as each page was first read, before the analytics tags run: the
Pixel sets `_fbp` once it has loaded, after that, so a visitor's first landing never had it, and /book sent the kept
landing, as it was read, with the lead. Production's first 76 touches (1–2 December 2026) carried no `_fbp`, and a
lead sent on staging from a page whose cookies were set after it was read carried neither (e2e/site-staging/lead.e2e.ts).
Meta still matched by the hashed number and the click cookie the server builds from `fbclid`, with less to go on.

## Decision

1. **A landing report reads Meta's cookies again as it goes**, and /book's first step as it is sent, and sends those:
   a cookie the browser holds then replaces the one the landing was read with, and one it no longer holds leaves the
   landing's own (`withMetaCookies`, `site/src/lib/attribution.ts`).
2. Nothing else changes: the API still drops both for a visitor who declined (0288, point 13), and the touch keeps
   them as before.

## Consequences

- A lead's touch, which every later conversion of the client reads, carries the Pixel's `_fbp` from the first form sent.
- A landing reported before the Pixel had loaded still has none; the lead that follows does.
- Tests: `test/dom/site-visit.test.ts` ("Meta's cookies"), `e2e/site-staging/lead.e2e.ts` (by hand, against staging).
