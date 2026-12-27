// A screen tells the technician, and their screen reader, where they are: its name
// goes in the browser's title, and the focus goes to its heading when it opens,
// rather than being dropped on the page when the last screen went. A second tap meant for the last screen does nothing
// on it: most have their one button in the same place (packages/ui/second-tap.ts).

import { useCallback, useLayoutEffect, useRef } from "react";
import { focusIfLost } from "@maneman/ui/arrival";
import { changedUnderfoot } from "@maneman/ui/second-tap";
import { useScreenTitle } from "@maneman/ui/useScreenTitle";
import { titles } from "../content.ts";

/**
 * Names the screen in the title, and answers a ref for its heading, which takes the focus once, when it first draws,
 * unless the screen has put it in a field of its own.
 */
export function useScreen(name: string | null): (heading: HTMLHeadingElement | null) => void {
  useScreenTitle(name === null ? titles.app : titles.of(name), titles.app);

  useLayoutEffect(changedUnderfoot, [name]);

  const focused = useRef(false);
  return useCallback((heading: HTMLHeadingElement | null) => {
    if (heading === null || focused.current) return;
    focused.current = true;
    focusIfLost(heading, { preventScroll: true });
  }, []);
}
