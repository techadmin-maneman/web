// When the app sends what it holds by itself (./outbox.ts): the next round's timer, and the wait after a round the
// phone's own store stopped with something sent, which is still on the phone and would go again.

type Send = () => Promise<unknown>;

/**
 * How soon a round that stopped for want of signal goes again. A photograph that does not go up never puts the app
 * offline (../api.ts), so coming back online cannot be what starts the next round.
 */
export const NO_SIGNAL_WAIT_MS = 30_000;

let timer: ReturnType<typeof setTimeout> | null = null;

/** When the app may next start a round by itself. */
let notBefore = 0;

export function noNextRound(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

/** The next round, while the app is in front. */
export function nextRoundIn(ms: number, send: Send): void {
  noNextRound();
  timer = setTimeout(
    () => {
      timer = null;
      if (document.visibilityState === "visible") void send().catch(() => undefined);
    },
    Math.max(0, ms),
  );
}

/** The phone stopped a round with something sent that it had not let go of. */
export function stoppedOnceSent(): void {
  notBefore = Date.now() + NO_SIGNAL_WAIT_MS;
}

/** A round now, or once the wait is over. A clock put back makes it no longer than that. */
export function inTurn(send: Send): void {
  const left = notBefore - Date.now();
  if (left > 0 && left <= NO_SIGNAL_WAIT_MS) nextRoundIn(left, send);
  else void send().catch(() => undefined);
}
