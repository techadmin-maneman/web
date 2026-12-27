// Go to anything from anywhere (ADR 0225): the header's search at a desk, which "/" takes the keyboard to from anywhere
// but a box, and on a phone a sheet the search button opens. Enter goes to the result marked, the first unless
// another was moved to (./search-results.ts).

import { VERBS } from "@maneman/brand/action-icons";
import { IconButton } from "@maneman/ui/IconButton";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { usePath } from "@maneman/ui/router";
import { SearchMenu } from "@maneman/ui/SearchMenu";
import { Suspense, useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { shell } from "../content.ts";
import { useResults } from "./search-results.ts";
import styles from "./search.module.css";

type SearchSheetPart = ComponentType<{ readonly onClose: () => void }>;

/** The sheet once its file has come, which it does ahead of being opened (preloadScreens). */
let ready: SearchSheetPart | null = null;

const SearchSheet = lazyScreen(async (): Promise<SearchSheetPart> => {
  const module = await import("./SearchSheet.tsx");
  ready = module.SearchSheet;
  return ready;
});

const words = shell.palette;

/** Whether the keyboard is in a box, where "/" is a character typed rather than the way to the search. */
const inABox = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

/** "/" from anywhere but a box goes to the search, whichever the window draws: the header's box, or its button's sheet. */
function useSlash(go: () => void) {
  useEffect(() => {
    const takes = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || inABox(event.target)) return;
      event.preventDefault();
      go();
    };
    window.addEventListener("keydown", takes);
    return () => {
      window.removeEventListener("keydown", takes);
    };
  }, [go]);
}

/** The header's search, which "/" takes the keyboard to from anywhere but a box. */
export function HeaderSearch({ className }: { readonly className?: string }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const { groups, state } = useResults(text, () => {
    setText("");
    box.current?.blur();
  });
  useSlash(
    useCallback(() => {
      box.current?.focus();
    }, []),
  );
  return (
    <SearchMenu
      className={className}
      label={words.label}
      value={text}
      onChange={setText}
      groups={groups}
      none={words.none}
      state={state}
      keyHint={shell.searchKey}
      inputRef={box}
    />
  );
}

/**
 * The phone's search button, and the sheet it opens, which closes as a result's page opens. On a page's head it is the
 * field the phone's frames draw, a white square with a control's edge; in the bar of a narrow window, its icon alone.
 */
export function PhoneSearch({ edged = false }: { readonly edged?: boolean }) {
  const [Opened, setOpened] = useState<SearchSheetPart | null>(null);
  const path = usePath();
  const open = useCallback(() => {
    // Drawn within the press where its file is here: an iPhone shows its keyboard for no box that takes the focus later.
    setOpened(() => ready ?? SearchSheet);
  }, []);
  const close = useCallback(() => {
    setOpened(null);
  }, []);
  useEffect(close, [close, path]);
  useSlash(open);
  return (
    <>
      <IconButton
        d={VERBS.search}
        edged={edged}
        className={edged ? styles.field : undefined}
        label={shell.search}
        onClick={open}
      />
      {Opened !== null && (
        <Suspense fallback={null}>
          <Opened onClose={close} />
        </Suspense>
      )}
    </>
  );
}
