// What stands over the sign-in as over every screen: the phone has stopped keeping what is done. The lines only a
// signed-in phone shows are in ./Banners.tsx.

import { formLine } from "@maneman/web-kit/kept-whole";
import { useSyncExternalStore } from "react";
import { broken, unsaved } from "../content/first.ts";
import { isStoreSilent, onStoreSilent } from "../store/failing.ts";
import { Strip } from "./Strip.tsx";

/** The phone's own store has stopped answering, so nothing done now would be kept until the app is loaded again. */
export function Unsaved() {
  const silent = useSyncExternalStore(onStoreSilent, isStoreSilent);
  if (!silent) return null;
  return (
    <Strip
      action={{
        label: broken.reload,
        onPress: () => {
          window.location.reload();
        },
      }}
    >
      {formLine(unsaved.line)}
    </Strip>
  );
}
