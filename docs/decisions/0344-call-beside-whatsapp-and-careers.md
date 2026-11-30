# 0344. Call beside WhatsApp, and Careers in the footer

- Status: accepted
- Amends [0263](0263-the-home-pages-order-and-bands.md), [0300](0300-payment-links-on-whatsapp.md) and [0326](0326-one-page-per-city.md)
- Date: 2026-11-30
- Topic: The site

## Context

The site's one way to reach the business was WhatsApp. On 30 November 2026 the owner asked: "Add a call CTA as well
wherever we have a WA us CTA", and "Add a career page in the footer that links to
https://maneman.m.frappe.cloud/jobs". The number to call is +91 90345 72990, and only the site changes. The apps keep
WhatsApp alone.

## Decision

1. **Call beside WhatsApp** (`tel:+919034572990`), wherever the site asks a visitor to message us:
   - the sticky bar on a phone's home page: a phone icon button beside WhatsApp's;
   - the footer's Reach us: the number to call under WhatsApp's;
   - the FAQ's intro: "ask on WhatsApp or call us";
   - a payment link's pages ([0300](0300-payment-links-on-whatsapp.md)): Call us beside the chat;
   - a form that failed to draw: Call us beside the WhatsApp button;
   - the referral booking: fully booked, too many tries, and an address not served;
   - `/stop`, where a message's link stops reminders: "message us at … or call us";
   - search engines: the business's `telephone` is the line to call; its contact point still opens the chat.
2. **The number is written apart from WhatsApp's**, as `CALL_NUMBER` in `packages/web-kit/whatsapp.ts`, beside
   `WHATSAPP_NUMBER` and `OPS_NUMBER`; the site's `call` (`site/src/content/site/contact.ts`) reads it. It is the same
   number today. A change of the WhatsApp number, as the banned-number runbook makes, must not move the line people
   call.
3. **A tap is reported** as `call_click`, as [0288](0288-attribution-and-conversions.md) already has every `tel:` link.
4. **The footer gains a Company column** with Careers, which opens the Frappe HR site's jobs page in the same tab.

## Consequences

- +91 90345 72990 now takes the site's calls as well as its WhatsApp.
- Jobs are posted on the Frappe HR site, not on this one.
