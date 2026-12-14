# 0416. The try-on's notice tells of a call

- Status: accepted, on the owner's approval of the words on 15 December 2026
- Date: 2026-12-15
- Topic: Privacy and accounts
- Amends [0362](0362-tryon-look-shared.md): the gate's current notice is `gate-v9`

## Context

Whoever tries a look on is a lead, whom Growth call as any other. The try-on's section of /notices tells who the photograph
reaches and that we may show them our ads.

## Decision

1. **The section gains one row**, before how to withdraw: "Calls and messages: We may call or message you about your look and
   a visit. Tell us to stop, or reply STOP, and we will."
2. **The lines keep their words and take new versions**: `gate-v9` and `photo-v9` on the site; `whatsapp-look-v2`,
   `whatsapp-photo-hi-v2` and `whatsapp-look-hi-v2` inside WhatsApp, whose published forms show the line alone and link to the
   section, so they do not change. Each records the section as it now stands.
3. **The versions before keep the words they were shown**, written out in `src/config/notices.ts`.
4. **All that held of `gate-v8` holds of `gate-v9`**: a look told to Meta and Google (`AD_SHARING_GATE_NOTICES`), a client's
   try-on kept (`KEEPING_NOTICES`).

## Consequences

- Only the version in force is recorded, as at every change of a notice: a page open from before it is refused its photo or
  its number, as any send that fails is, until it is loaded again.
- Tests: `test/worker/privacy/notices.test.ts`, `e2e/try-flow.e2e.ts`.
