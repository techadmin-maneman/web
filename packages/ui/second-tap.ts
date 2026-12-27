// A finger taps one spot twice, and between the two what stands there changes: a panel opens or closes, or a screen
// arrives. The second was meant for what the first was made on, never for what has come under it, so it does nothing: a
// question's No, tapped twice, started the visit beneath it. A press anywhere else counts at once.
//
// Every panel tells of itself (./useModal.ts); a screen whose buttons stand where the last one's did tells of its arrival.
// What a panel says as it opens has its own rule, for a press anywhere on it (./useRead.ts).

/** How long after a change a tap where the last one was made before it is still that one's second. */
const SECOND_MS = 500;
/** How far from the first a second tap lands at most. */
const SPOT_PX = 40;

interface Spot {
  readonly x: number;
  readonly y: number;
}

let changedAt = -Infinity;
let last: Spot | null = null;
/** Where the last press before the change was made, until one is made elsewhere: that finger is tapping no more. */
let under: Spot | null = null;
let isSecond = false;

/** Says that what stands on the page has just changed under whoever is pressing it. */
export function changedUnderfoot(): void {
  changedAt = performance.now();
  under = last;
}

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    ({ clientX: x, clientY: y }) => {
      const isThere = under !== null && Math.hypot(x - under.x, y - under.y) <= SPOT_PX;
      isSecond = isThere && performance.now() - changedAt < SECOND_MS;
      if (!isSecond) under = null;
      last = { x, y };
    },
    true,
  );
  window.addEventListener(
    "click",
    (event) => {
      // One with no count is a key's or a screen reader's, which has no spot.
      if (!isSecond || event.detail === 0) return;
      isSecond = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}
