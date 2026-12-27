// Copies what a person quotes or sends on, a reference or a link, and says so: a tick and "Copied" for two seconds. Where
// the page may not write to the clipboard, the whole of it stands in the button's place, chosen, for the person to copy.

import { ICONS } from "@maneman/brand/icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button.tsx";
import { typeLook } from "./type.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import styles from "./copy-button.module.css";

/** How long it says so. */
const COPIED_MS = 2000;

/** False where the page may not write to the clipboard. */
async function copied(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The whole of it, chosen, and the keyboard on it: the button that had it has gone. */
function Whole({ text }: { readonly text: string }) {
  const whole = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const shown = whole.current;
    if (shown === null) return;
    shown.focus();
    window.getSelection()?.selectAllChildren(shown);
  }, []);
  return (
    <span ref={whole} tabIndex={-1} className={typeLook("caption", styles.whole)}>
      {text}
    </span>
  );
}

export interface CopyWords {
  readonly copy: string;
  readonly copied: string;
}

export function CopyButton({
  text,
  words,
  children,
}: {
  readonly text: string;
  readonly words: CopyWords;
  /** The part of it that is read beside the button, which gives way to the whole. */
  readonly children?: ReactNode;
}) {
  // `times` starts the two seconds again for a second press.
  const [done, setDone] = useState<{ readonly as: "copied" | "refused"; readonly times: number } | null>(null);
  useEffect(() => {
    if (done?.as !== "copied") return undefined;
    const over = window.setTimeout(() => {
      setDone(null);
    }, COPIED_MS);
    return () => {
      window.clearTimeout(over);
    };
  }, [done]);
  const copy = async () => {
    const as = (await copied(text)) ? "copied" : "refused";
    setDone((last) => ({ as, times: (last?.times ?? 0) + 1 }));
  };
  if (done?.as === "refused") return <Whole text={text} />;
  return (
    <>
      {children}
      <Button
        words
        variant="secondary"
        size="small"
        icon={done === null ? undefined : ICONS.tick}
        onClick={() => void copy()}
      >
        {done === null ? words.copy : words.copied}
      </Button>
      <VisuallyHidden role="status">{done === null ? "" : words.copied}</VisuallyHidden>
    </>
  );
}
