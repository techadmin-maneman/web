# 0469. A second tap is the first one's

- Status: accepted
- Date: 2026-12-27
- Topic: Platform
- Amends [0464](0464-one-message-one-question.md) on the foot a question gives back, now one case of this
- Amends [0053](0053-the-technician-app-offline.md) on a step that slides in, whose own 350 ms are gone

## Context

A finger taps one spot twice, and between the two what it pressed goes or changes. "Not yet", tapped twice at the door,
started the visit of a client who was not home, and a visit started can be no no-show. Release, tapped twice, released the
next referral unread. A sheet guarded its opening, a drawer's foot its coming back and a technician's step its first 350 ms,
each by its own code, and every other place that puts one thing where another was pressed by none.

A guard by the spot and the time alone refused what had been there all along: 12:00 then 4:00 side by side. One told by each
panel and screen that it had closed or come missed whichever did not say so.

## Decision

1. **A press counts on what stood there when the last press was made, unchanged, and on what has stood there for half a
   second with nobody pressing. On anything newer it does nothing.** "There" is within 40 px of the last press for a
   finger, 10 px for a mouse, and for Enter and Space the control that has the keyboard. A press ends on what it began on.
2. **Nothing says that it came or went.** What stands there is read by hit test, as the press is made and in the frame after
   the page changes (`packages/ui/standing.ts`). Each app starts it once (`refuseSecondTaps`, `packages/ui/second-tap.ts`).
   A new screen passes nothing. It is in each app's first script, as a fetch of its own
   could fail and leave a question's foot without it.
3. **The same control** is the same element with the same words, figures left out. The one pressed is told from itself by its
   group's, panel's and page's names too, so a step's Next is another once the step has changed; and by having been sent, so
   Resend answered between two taps sends once. It is told so for as long as presses follow near it: a tap beside it in a
   burst makes nothing old.
4. **What it leaves alone:** a screen reader's press, typing, quick work on what stays where it was, and what is marked
   `data-at-once`: the way to the SOS, and the button held for it.
5. **A sheet still takes no press anywhere on it for its first half second** (0464), as it must be read. The two run together.

## Consequences

- A person who means to press what has just come under their finger waits half a second. A burst of taps never gets through.
- Enter pressed twice on a button that sends still sends twice where the answer comes between, so that a row can be moved up
  several places by it.
- What a window of another site in the page, or the phone's own camera, uncovers is not guarded: its presses are not heard.
- The browser tests press faster than a person. A click of theirs within reach of the last waits half a second
  (`e2e/support.ts`); a test of this rule, or of quick work, presses by the mouse or the finger itself.
