# 0169. Supplier claims

- Status: accepted. Amended 18 November 2026, on the owner's ruling: a hair system's failed check names the points it failed (item 2). Amended 22 December 2026, on the owner's ruling: each step's note is kept apart (item 4).
- Date: 2026-10-12
- Topic: Field work

## Context

Receipts record what arrived damaged or failed its check, which never enters stock (ADR 0167). Technicians hand back pieces that came off clients (ADR 0163). The owner ruled on 11 October 2026 that returned pieces are claimed on the supplier under its warranty, and that a return outside warranty is written off with a reason and a photograph.

## Decision

1. **A claim is a row of `supplier_claims`,** numbered CL-0001 on, for one stock code from one receipt line: how many, why (damaged, failed its check, or under warranty), and one unit's price on the order, in its currency.
2. **A receipt drafts its own claims,** in its batch: one for a line's damaged units and one for those that failed their check. A hair system is checked on arrival against base size, colour against the ring, density, lace and knots, and its label: ops choose which in Settings › Purchasing (`receipt_checks`). A hair system's line with failed pieces names the points they failed, of those checked, and its claim carries them (`supplier_claims.failed_points`), so the supplier is told what was wrong. The points are the line's, as its claim is: what its failed pieces failed between them, not each piece's own. With every check switched off, none is asked for. The five points are fixed in code; ops switch each on or off, and a new one is a code change.
3. **A returned piece handed in is traced to its supplier** by its unit's first move, the delivery a receipt line made. Its warranty runs from the receipt's day, in India, for the supplier's warranty days. Inside it, Operations ACT may claim it; a warranty claim is for that one piece. Any returned piece may instead be written off with why. Either way it is settled once, and its unit is written off.
4. **A claim moves on once each step:** drafted, then sent with a note (Operations ACT), then settled by Operations MANAGE as a credit of an amount, a replacement, or rejected. A drafted claim not worth sending is withdrawn with why. Each step's words are kept apart (`note_sent`, `note_settled`, `note_withdrawn`), and its drawer names each; a claim from before keeps its one `note`, as nothing says which step wrote it. Each step is audited only when it lands.
5. **Operations › Purchasing** lists open claims and the latest settled, and the returned pieces to settle with each one's warranty.

## Consequences

- A write-off's photograph comes next, required then; a claim may carry one too.
- An accepted credit becomes a vendor credit in Books against the receipt's bill, after this.
- The supplier scorecard reads claims and failed checks from here.
- Tests: `test/worker/purchasing/supplier-claims.test.ts`, `e2e/ops/supplier-claims.e2e.ts`.
