// The app's messages (packages/ui/Messages.tsx), fetched behind the first screen, which has nothing to say yet; what is
// said before they are here is kept for them. A fetch that fails with nothing said is left alone, so a signal that goes
// as the app opens takes no screen away: it is asked for again, as any part is, once there is something to say.
// This hears from the first screen on, and forgets as the person signed in goes, whether or not they ever came.

import { lazyScreen } from "@maneman/ui/lazyScreen";
import { forgetSaid, hearSaid, onSaid, saidNow } from "@maneman/ui/say";
import { Suspense, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { putBack } from "../api.ts";
import { kit, me, today } from "../content.ts";

const messages = () =>
  import("./said-parts.ts").then(({ messagesWith }) => messagesWith(putBack, undefined, () => me.incentives.failed));
const Messages = lazyScreen(messages);

const hasSaid = (): boolean => saidNow() !== null;

export function Said() {
  const [isHere, setIsHere] = useState(false);
  const isSaid = useSyncExternalStore(onSaid, hasSaid);
  useLayoutEffect(() => {
    hearSaid();
    return forgetSaid;
  }, []);
  useEffect(() => {
    messages().then(
      () => {
        setIsHere(true);
      },
      () => undefined,
    );
  }, []);
  // Asked for by what was said, they stay: gone with its words, they would hear nothing said after.
  if (isSaid && !isHere) setIsHere(true);
  if (!isHere && !isSaid) return null;
  return (
    <Suspense fallback={null}>
      <Messages words={{ undo: kit.arriving.undo, again: today.retry }} />
    </Suspense>
  );
}
