# 0349. Stock movements from a file

- Status: accepted, on the owner's ruling of 1 December 2026
- Date: 2026-12-01
- Topic: Field work

## Context

Setting up the production console, the owner asked for "CSV upload for stock movements, with a downloadable template
built from the places and stock". Record a movement takes one at a time, and opening stock across the warehouse,
stockrooms and every kit is many rows. Asked, the owner chose that the file takes all four movements, delivery,
transfer, count and write-off, and leaves hair systems out, since they move by their labels.

## Decision

1. Stock's head has Upload movements beside Record a movement, for one who may record movements at a place in use.
2. Its template lists each place in use that the caller may record at (GET /api/stock's `recordable_places`, of the
   places they see; Record a movement offers the same), the warehouse first, and each item that is neither a hair
   system nor retired,
   with what the place holds now. Ops fill in a row's movement and quantity, and where it needs them the place to send
   to, a lot and expiry, or a note; a row with no movement is passed over.
3. The file is read in the console in its order, and each row checked as Record a movement checks it, against what its
   place holds by then. A place is named by its ID or by a name only one place has. Every refused row is said with its
   line, and nothing is recorded while one is.
4. POST /api/stock/movements writes up to 50 rows, each through the same domain call as its own route and with the
   same audit entry. A row naming a place outside the caller's cities, a hair system, or a transfer to the place it
   leaves writes nothing. The rows are written in order, since a count reads what the place holds by then, so a row
   refused or failing as it is written stops the rest; the answer is the stock as it now stands, how many rows landed,
   and why the next did not, and the rows that landed raise their low-stock alerts. The console sends 25 rows a
   request, well within a request's budget of queries, and stops at the first refusal.

## Consequences

- A file is not all-or-nothing: what landed before a refused row stays, and the console says up to which row, to be
  deleted before the file goes again.
- Where a request's answer never comes, the file stays in its box and the next press goes on from that request: the same
  rows under the same key, so each is recorded once. That place goes with the drawer, and 23 hours after the request, as a
  key is kept for a day. What is said stays: its rows may have landed too, to be checked in Latest movements and those
  recorded deleted from the file.
- A transfer to a hub or stockroom is on its way until received there, as one recorded by hand is.
