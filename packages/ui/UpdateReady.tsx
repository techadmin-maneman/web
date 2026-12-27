// Says that a new build of an app is waiting (packages/web-kit/sw-update.ts), in the message at the foot of the window
// (./Messages.tsx), with the button that loads it. It stays until it is pressed or swiped away, and gives way to what a
// save says. It stays out of the way: the app takes the build by itself at its next quiet moment, which `atRest` names,
// signed in on its first screen. In the middle of something (packages/web-kit/mid-act.ts) it is not said (./Messages.tsx).

import { applyUpdate, atRest, onUpdateReady, updateReady } from "@maneman/web-kit/sw-update";
import { useEffect, useSyncExternalStore } from "react";
import { stand } from "./say.ts";

export function UpdateReady({
  copy: { line, action },
  resting,
}: {
  readonly copy: { readonly line: string; readonly action: string };
  /** Whether loading the app again here loses nothing. */
  readonly resting: boolean;
}) {
  const ready = useSyncExternalStore(onUpdateReady, updateReady);
  useEffect(() => {
    atRest(resting);
    return () => {
      atRest(false);
    };
  }, [resting]);
  useEffect(
    () => (ready ? stand({ words: line, action: { label: action, onPress: applyUpdate } }) : undefined),
    [ready, line, action],
  );
  return null;
}
