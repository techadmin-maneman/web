# 0441. Calls in the flows, and versions a release cannot run

- Status: accepted
- Date: 2026-12-23
- Topic: Messages and the CRM
- Amends [0440](0440-flows-move-by-events.md): which version a release goes by, and how a run is kept for the release
  before (point 10).

## Context

A flow is to place calls beside its messages. The release before this one stops a whole flow whose newest version it
cannot read, and stands still at a step it cannot run, so a version with a call would silence its flow after a rollback,
which production makes by itself.

## Decision

1. **A version says what a release must be able to do to run it** (`flow_versions.engine`): 1 is messages, waits, checks
   and fall-offs, 2 calls as well. A release goes by the newest version in force that it can run and passes over any
   other. `live_at` says when a version came into force; `in_force_at`, which the release before reads, has a date only
   where the engine is 1. Whoever publishes a version writes all three.
2. **A run on a version the release before cannot run keeps its place apart** (`on_version`, `on_step`, `on_left`). What
   that release reads is the newest version it can run, and no step, so it goes on from the first step past all that was
   done, and sends no message twice. This release, once back, goes on from the place kept.
3. **A release that meets a run on a version past it does the same by itself,** so a later engine needs no more columns.

## Consequences

- Tests: `test/worker/flows/release-before.test.ts`, `test/worker/flows/switch.test.ts`.
