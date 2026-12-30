# Four WhatsApp messages go out as utility, not marketing

- **Asked:** "Move try on result v1 WA message to a utility message. Currently, several mesages are not getting delivered because of error: 131049: This message was not delivered to maintain healthy ecosystem engagement" (30 December 2026), and of three more like it: "do the other three too".

## Means

- The try-on's look, a demo's confirmation, the care message for somebody's own patch and "we don't come to your address" go out as versions WhatsApp files as utility, so it does not refuse them as it does many marketing messages.

## Now

- WhatsApp files a template by what it says, whatever we submit it as, and refuses many marketing ones (docs/decisions/0276-a-message-whatsapp-refuses.md).
- A template's category cannot be changed once it is approved, so each has a next version with the promotion taken out, submitted as utility on 30 December through Meta's own API.

## Change

| Next version             | Takes over from          | Language | Words                                                                                                                                                                                                         |
| ------------------------ | ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tryon_result_v3`        | `tryon_result_v1`, `_v2` | en       | "Hi {{1}}, the look you asked for is ready.\nIt's an illustration made from your photo." The picture as its header, no button                                                                                 |
| `tryon_result_v3`        | the same                 | hi       | "नमस्ते {{1}}, आपने जो लुक माँगा था, वह तैयार है।\nयह आपकी फ़ोटो से बना एक चित्रण है।" Read by the owner                                                                                                      |
| `consultation_booked_v3` | `consultation_booked_v2` | en, hi   | v2's words without "free" and "मुफ़्त"; the same button and params                                                                                                                                            |
| `own_patch_care_v2`      | `own_patch_care_v1`      | en       | "Hi {{1}}, your visit is done.\nHow to look after your hair patch: {{2}}\nAny question, reply here."                                                                                                          |
| `address_not_served_v4`  | `address_not_served_v3`  | en, hi   | "Hi {{1}}, your booking wasn't made.\nPincode {{2}}, your address on file, isn't in our service area. If you've moved, change your address in the Mane Man app." Its Hindi read by the owner; the same button |

- Worth having, only if small: once a day, each template in force is compared with the category WhatsApp files it under; one we send as utility and it files as marketing is told to ops once.

## Not in scope

- Nothing is sent to anybody, and nothing is submitted by the builder: submissions are the master's.
- The launch, waitlist, referral and next-visit messages stay marketing, as the owner ruled.

## Done when

- Each is sent in place of the one before it, only once WhatsApp says APPROVED and still files it as UTILITY; until then today's goes.
- The look goes with no booking link: a send with a param more than its template has is refused.
- Whoever chose Hindi gets the Hindi of the new version, never an older one that is filed as marketing.
- Inside an open chat, where the look goes as an ordinary message, it reads as today.
- The console's words for each, the samples, the rows (by a migration), ADR 0276 point 7 and `docs/whatsapp-templates.md` say the same.

## Questions asked

1. Is the Hindi right, and do the other three go the same way? **Answer:** "yes, Hindi is right, do the other three too"

## Open

- The daily comparison with WhatsApp's category is over the size it was allowed, so it waits for a later pull request.
