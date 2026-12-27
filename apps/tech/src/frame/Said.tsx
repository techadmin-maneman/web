// The app's messages (packages/ui/Messages.tsx), fetched behind the first screen, which has nothing to say yet; what is
// said before they are here is kept for them. A fetch that fails with nothing said is left alone, so a signal that goes
// as the app opens takes no screen away: it is asked for again, as any part is, once there is something to say.

import { lazyScreen } from "@maneman/ui/lazyScreen";
import { onSaid, saidNow } from "@maneman/ui/say";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { kit, today } from "../content.ts";

const messages = () => import("@maneman/ui/Messages").then((module) => module.Messages);
const Messages = lazyScreen(messages);

const hasSaid = (): boolean => saidNow() !== null;

export function Said() {
  const [isHere, setIsHere] = useState(false);
  const isSaid = useSyncExternalStore(onSaid, hasSaid);
  useEffect(() => {
    messages().then(
      () => {
        setIsHere(true);
      },
      () => undefined,
    );
  }, []);
  if (!isHere && !isSaid) return null;
  return (
    <Suspense fallback={null}>
      <Messages words={{ undo: kit.arriving.undo, again: today.retry }} />
    </Suspense>
  );
}
