# 0248. A technician's safety on a visit

- Status: accepted. Amended 18 November 2026: Operations see the SOS of their own cities' technicians, a national grant every one (item 6). Amended 27 December 2026: the technician is told what became of an SOS within 20 seconds, over anything on the screen; an alarm is one record; and nothing on the Safety sheet moves (items 4, 5, 7 and Consequences). Amended 29 December 2026: each hold of the SOS has a key of its own (items 4, 5 and Consequences). Amended 30 December 2026: what is said after a late answer, to two technicians on one phone, and by a key of an earlier SOS (items 4, 5 and Consequences).
- Date: 2026-11-11
- Topic: Field work

## Context

The technician redesign's brief (`docs/prompts/tech-redesign.md`, "Safety") asks for a shield in every visit header.
It opens a sheet saying ops can see the technician's location until the visit closes, an SOS held for three seconds,
and ops' line and 112. Live location runs from check-in to the close. PLAN.md section 5, gap 14, adds an urgent alert to
ops and a banner on every console screen until it is handled. Because this keeps and deletes a technician's personal
data, the plan's short version went to the owner first, and they approved it on 11 November 2026, with the position
sent every two minutes.

## Decision

1. **Where the technician is, from check-in to the close.**
   - While the app is open, the phone sends its position every two minutes for today's visit that is checked in and not
     closed (`POST /api/tech/jobs/{id}/position`). A web app cannot do this in the background.
   - The visit keeps the latest reading alone (`visit_positions`, one row per visit). A later reading replaces an
     earlier one, and one arriving late changes nothing.
   - The API takes a position only for the technician's own visit while it is under way: its check-in standing, and the
     visit `dispatched` or `in_progress`. A move that sets the check-in aside ends it until the new check-in.
   - The Safety sheet says ops can see the location only while the visit is under way.
2. **Gone when the visit no longer needs it.** A trigger deletes the visit's position when the visit closes (completed
   or terminated), is cancelled, is given to another technician, is moved to another time, or is deleted. The hourly
   housekeeping deletes any position not heard for 12 hours, in case a close never comes (`POSITION_KEPT_HOURS`).
3. **The SOS is held for `--duration-hold` (three seconds),** with a fill crossing it, and letting go sooner sends
   nothing (`HoldButton` in packages/ui). Under reduced motion no fill is drawn, as it could only jump to full, and the
   line beneath says "Keep holding…" while it is held.
4. **It goes at once.** The phone sends a quick reading of where it is, from what it knows already (`POST
/api/tech/sos`); the sheet says it is sending meanwhile. A closer reading follows once the phone has it (`POST
/api/tech/sos/{id}/position`), which updates the SOS and raises and pages nothing. A reading carries the time the
   phone took it, not the time it was sent. It names the visit only where it is
   the technician's own and under way, so an SOS from tomorrow's card names no client. It saves `sos_alerts` and pages
   the urgent space at once with the technician's name and the visit (`sos:<id>`, an urgent kind), with a link to the
   console. The page carries no position: the alert log keeps a page for months, and the logs keep it too, longer than
   an SOS needs. The banner shows where they were. There is one open SOS per technician: a second press while one is
   open is the same SOS, and pages nobody again. No press waits on another: held again while the first is on its way, a
   second request leaves at once. A request waits three seconds at most for the phone's position, a question about the
   location left unanswered included, and goes without one; put away or locked meanwhile, the phone sends it then and
   there, and the browser carries it on though the page stops. The phone vibrates once it is sent, and as it fails.
   Each hold has a key of its own and the next number on the phone. The key goes with the request, as every other write's
   does (`X-Client-Event-Id`), and the SOS keeps the newest 50 it stands for (`sos_alerts.holds`): a key it has already
   never raises, reopens or pages again, however late or often it comes. All holds up to the last one ops are known to
   have, or that "I'm safe" was said after, are settled, and nothing is said of one of them that fails or hangs. A hold
   lost after that is always said, though ops handled another meanwhile. Of a technician's SOS the one written later always
   bears the later time, by a millisecond if need be, though a stalled request began before the other. After "I'm safe" one still waiting for its
   position never leaves, as it would call ops again.
   An alarm is one record on the phone, from its first hold until the technician says they are safe, ops have handled it
   or one is raised on another visit: the visit, whose it is and the last place known. Every request of it carries them.
   A sheet closed, a failure, the app read again or a sign-out changes what is shown of it and never the record. One
   held outside a visit names the alarm's, else the visit under way, else none.
5. **While it is open,** each position the phone sends updates it too. The phone shows "SOS sent <time>" and
   "I'm safe". "I'm safe" records `safe_at` and tells the urgent space once (`sos_safe:<id>`); the SOS stays open. It
   names when that SOS was sent and every hold it is said after. The SOS takes on the keys that have not reached us, so
   such a hold joins it as it comes and calls nobody. One said of an SOS raised again since, or that does not name each
   hold the SOS stands for, as one held on another phone, writes nothing, and the technician is told to call ops or say
   it again: it never stands ops down from a hold made after it. An app from before holds had keys names none, and is
   taken as it was. Held
   again after "I'm safe", it is raised again from that moment, on the visit it carries, its position brought up to date where it carries a later one. Each
   page goes again at most once in five minutes (`PAGE_AGAIN_AFTER_MINUTES`, kept in `paged_at` and `safe_paged_at`),
   so a session cannot flood the urgent space, but an SOS raised again after a "safe" ops were told is always paged:
   ops' last word is never "safe" while an SOS stands. Between pages the banner says where the SOS stands. Where "I'm safe"
   is not answered the phone asks the API whether it has it, and only where it has not, or cannot say, does the sheet
   say so and tell them to call ops. Once ops have handled it, the sheet starts afresh.
   An answer always settles the hold it was asked with. What it says of now depends on whether more was heard since it
   was asked: if not, one that says none is open ends whatever the sheet shows, whichever SOS it names; if so, it ends
   only the SOS it names. One that says an SOS is open is shown unless a later one is known, or that one is over; over by
   the technician's own word or ops', it settles no hold made after that. A hold said not to have gone, and then answered
   for late by an SOS that is over, reached ops, yet "Not sent" stays until what stands now is answered: asked at once, by a
   request shared with no earlier one, and every five seconds. So with no signal it may stay though ops had that hold.
   While an SOS said safe waits for ops, a key of any earlier SOS of that technician reads as it does; a key that reached
   nobody reads as never here.
   "I'm safe" is pressed on purpose or not at all. The sheet has one frame in every state: the cross, "I'm safe", the SOS
   and the two calls each stand in a place of their own, kept while they are not drawn, and only the words change, in a
   room as tall as the tallest at that width, language and size of text. What became of an SOS stands with it in the
   sheet's foot, which never scrolls, so no window is too short to show it; "I'm safe" takes the location line's place,
   to the left of the cross. As "I'm safe" goes, a keyboard that was on it is on the sheet's title. In a window 480 px high or less and more than 600 px wide, a phone on its side, the sheet is up
   to 640 px wide, the words stand beside the SOS, and "I'm safe" is in the head's row by the title, so nothing is
   scrolled to; while "I'm safe" is not drawn, a finger there drags the sheet shut by its head. The SOS's place says "SOS sent" once ops have
   it. "I'm safe" is a finger's width (48 px) or more clear of every other control (`e2e/tech/safety-finger.e2e.ts`).
   No press on the sheet counts that began before, or within half a second after, what it says now was drawn: a
   finger still down from the hold, or a tap meant for what the sheet opened over (`says` on `Sheet` in packages/ui).
   "I'm safe" waits besides for half a second with no press anywhere on the sheet, so one spot tapped over and over never
   says it. What will not take a press is not drawn pressed. Holding the SOS always counts, and a hold ends by the finger
   or key that began it, by the window losing focus or by the page put away: a panel that opens by itself does not end it.
6. **Operations see each open SOS of a technician in their cities as a red banner on every console screen**
   (`GET /api/sos`, Operations · View); a national grant sees every one, and a technician with no city only a national grant. It names the technician, the visit's client and time, when it was sent, and whether they said they are safe.
   While there is a position it gives a map link and the time of that position, which is where they were, not
   necessarily where they are. The read carries nothing the banner does not show. Someone with Operations · Act marks it
   handled (`POST /api/sos/{id}/handled`). That keeps who and when, blanks the position, and resolves both alerts. A
   grant of one city does not see the banner. That waits for SOS routed by city.
7. **What is kept.** A position lasts no longer than its visit. An SOS keeps who sent it, the visit, when it was sent,
   said safe and handled, and who handled it. Its position goes once it is handled. Neither table is a client's record,
   so neither is in the client data register (`src/policy/personal-data.ts`), although a position on a visit is at the
   client's address while it lasts. Neither is copied to analytics, and the position is kept out of the call audit log.
   The phone keeps the alarm's last place in its own storage, over a sign-out too, until ops have the SOS or another
   technician signs in; one older than the API keeps a visit's position is never sent, and is deleted as the app is next
   opened. A reading is kept for the technician it was taken for alone, and another's is forgotten as they sign in.
8. **Counsel's line.** The technicians' privacy notice must carry counsel's line on live location and SOS positions
   before this reaches production. Staging may run it before then.

## Consequences

- A visit's position on the console exists only on an open SOS. No screen tracks a technician otherwise.
- A phone that is closed or has no signal sends nothing, and the position is the last one that reached us.
- An SOS raised with no signal fails on the phone, which then says when it was tried and to call ops or 112. It is not
  queued for later.
- The technician is told what became of an SOS within 20 seconds of holding it, whatever the signal does: three for the
  position, twelve for the request, four for asking the API after it. One still on its way after five seconds, its sheet
  closed, opens the sheet again to say so, with both calls, and one that goes with its sheet closed opens it to say it was
  sent. The page is not loaded again by itself, for a new build or a
  file a release removed, while one is on its way, a failure is unread, or a sheet that says it was sent is open
  (`packages/web-kit/mid-act.ts`).
- An SOS that did not go comes before everything else on the screen, wherever the technician is by then: the app's frame
  opens the Safety sheet over any screen and any other panel at once, and no other opens over it, with the SOS there to
  hold again. What stands beneath keeps what was typed in it. The phone marks an SOS before it goes, so one
  whose app was closed meanwhile is said as the app opens, with its day where that was an earlier one. While the sheet
  says it is on its way or did not go, only its cross closes it: a tap outside, a drag or Back would lose it unread. Closed, it is not said again, and the alarm stands for the next one held. The
  mark goes once ops have the SOS. It names
  whose it is and outlasts a sign-out: the sheet stays over the sign-in with the two calls alone, opens there too where
  the app was closed and its session ended since, and goes, unsaid, as another technician signs in. What is said of one
  technician's SOS is never replaced by what is heard of another's who signed out before: that is noted on the alarm. A
  technician who signs in again on the phone that raised one, the app not closed since, has the API asked where it stands until it
  answers, and one ops have open opens the sheet, though they may have been told of it before. Whoever holds the
  phone sees it there, and its cross ends it for good. An answer can be lost and the SOS still have reached ops, so the phone asks `GET /api/tech/sos` first,
  by the hold's own key, and is told of the SOS that is open, or of the one that has that key, handled included. It says
  the hold did not go only where the API has neither, or cannot be asked. While it says so, or that "I'm safe" was not
  told, it asks again every five seconds, so it puts itself right once the signal is back.
- An app opened again knows only the key of the last hold. An older one, or one from another phone, that lands after
  "I'm safe" then calls ops again, and the sheet says so once it next asks: it errs to a call.
- Migration 0343 adds the keys to `sos_alerts`, empty to begin with. The Worker already deployed names its columns, so it
  writes and reads as before, and an app that sends no key raises an SOS as it did.
- Migration 0207 adds two tables and a trigger that writes only to one of them, so the Worker already deployed is
  unaffected.
