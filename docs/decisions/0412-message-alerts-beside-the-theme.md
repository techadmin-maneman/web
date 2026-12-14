# 0412. Message alerts beside the theme

- Status: accepted, on the owner's approval of 14 December 2026
- Date: 2026-12-14
- Topic: Messages and the CRM
- Amends [0388](0388-every-message-in-the-chat.md), point 7: once someone has chosen on a device, the banner asks no more

## Context

Alerts could only be turned on, from a banner over every page that stayed until they were. Someone at a shared desk, or
whose phone already rings, had no way to say no, and no way to turn them off again but the browser's own settings.

## Decision

1. **On and Off stand beneath the theme** in the account menu, and in More's "You" on a phone, for someone whose phones
   ring. They are for the device in hand. Where its browser blocks the console's alerts, that is said beneath them.
2. **Off lets the browser's subscription go**, then takes the device off the person's list
   (`POST /api/message-alerts/phone/off`). In that order, so a page closed at once, or without a signal, rings no more:
   where the API does not hear, the next push finds the address gone, and it is dropped then.
3. **The choice is kept in the browser** (`mm-ops-alerts`), as the theme is, and a device turned off is not subscribed
   again as the console opens, though the browser still allows it.
4. **The banner asks until someone has chosen once, On or Off**, then never again on that device, unless it was On and
   the browser has since let go of it, as clearing its permissions does: the alerts they asked for have stopped, so it
   says so. What comes of asking, blocked or not turned on, is still said there.

## Consequences

- Turning alerts off says nothing to a manager but the count of devices on the Care team page, as before.
- A browser whose storage is cleared is asked again.
- Tests: `test/dom/ops-alerts-choice.test.ts`, `test/worker/care/message-alerts.test.ts`.
