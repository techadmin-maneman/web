# 0454. A private library that calls answer from

- Status: accepted
- Date: 2026-12-25
- Topic: Messages and the CRM

## Context

An AI call can answer only what its script covers. What a client may ask is spread over the site's copy, the Words page, the areas and
Settings, and some of what a call should know (prices, script suggestions, the brand's voice) cannot be in this repository, which is public.

## Decision

1. **A library in the database, private, read by each kind of call.** An item has a name, a role (knowledge, prices, script suggestions,
   brand tone) and versions, one of them in use. Every change names the revision it was made over; of two at once, the second is refused.
   Two names that read alike are one, so nobody mistakes a file for another.
2. **One item is our own, "Mane Man", and nobody edits it.** `npm run words` writes what the site says into `src/config/library.json`,
   each line the Words page may change held by its key. A job makes the item every five minutes from that file, the words last published,
   the rules in Settings on moving, cancelling, referrals and other brands' hair patches, and the areas served, and keeps a version where
   it changed. If it can't be made, or a price is in it, the last good one stays and Growth are told. The areas are said by city, with
   each city's pincodes; where they would take more than a third of what a file may hold, the pincodes alone.
3. **The guide on cost, what the other guides say of cost, and other treatments' prices are left out of it.** A price is the technician's to
   say, at the demo.
4. **A file is read into text in the browser, and the server trusts none of it.** The file's kind is told by its bytes; its text is cleaned,
   and refused if it is empty or over 40,000 characters. What a reader can't give is said before the file is added: a PDF's pages with
   no text and those cut short, and a Word file's headers, footers, footnotes, pictures, formulas and list numbers. The reader loads only once a file is chosen, and the Worker stays small.
   A Word file is a zip the browser inflates and parses by itself, so it needs no library. A PDF needs one: `pdfjs-dist`, Mozilla's own,
   which reads in a worker the console's policy already allows, in its build for older browsers. `unpdf`, the same code in one file, is about 120 KB smaller but has no
   worker, so the page would stand still while it reads. Reading in our Worker would add either to every request's code.
5. **Calls use the text, never the file.** The original is kept in a bucket of its own, `LIBRARY`, for whoever wants it back: while it is
   in use, then for a year. A file is uploaded first and added after; one never added is deleted within a day or so. Where the
   original of the text in use is lost, the same file may be put in its place again; the same words are refused otherwise.
6. **A price file's text and original are given only to whoever may see Settings, Prices**, who alone may change one or move a file into or
   out of that role. Others see its name and role. Each version keeps the role it was replaced in, so an item moved out of Prices
   gives everyone the text it has then, which the console asks about first, and its older price lists to nobody else. To say that
   words sent are in the library already costs one who may not see prices an upload of the day's, so none are found out by trying.
7. **A file is due a check 90 days after its last**, a setting (`library_check_days`).
8. **A kind of call picks its files as part of its version** ([0453](0453-kinds-of-call.md)), so a pick reaches calls once the kind is
   approved. Our own item goes to every kind. A file's next text reaches the kinds that use it at once: it was read as it was put in.
9. **A file is not retired while a kind uses it**, in the version calls go by or in its draft. The two are asked again in SQL as each is
   written, so an item is never retired as a kind takes it up. A retired kind uses none, and comes back only once its files have. A
   version gone back to may name a retired file, which holds back its approval.
10. **A kind's files and our own item are at most 80,000 characters together**, asked as the kind is approved.

## Consequences

- The `LIBRARY` bucket must exist in an environment before a deploy that binds it.
- A Words change reaches calls within minutes of its publish, on production too, where the site itself waits for a release.
- 40,000 characters, and 80,000 together, are guesses until calls on staging prove them.
- A longer text put in place of a file can take a kind on calls past what its files may be together. Its next approval says so.
- A release from before this one cannot read a kind saved since, as its version names files.
