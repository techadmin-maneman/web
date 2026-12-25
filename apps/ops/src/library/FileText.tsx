// A library file's text as calls have it: its first lines, and the whole of it on a press.

import { typeLook } from "@maneman/ui/type";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { pagesOf } from "@rules/policy/library.ts";
import { useRef, useState } from "react";
import { library as copy } from "../content/library.ts";
import styles from "./library.module.css";

const FIRST_SHOWN = 700;

/** Where a long text is cut: after a paragraph, else a line, else a word. */
function cutOf(text: string): number {
  if (text.length <= FIRST_SHOWN) return text.length;
  const ends = ["\n\n", "\n", " "].map((end) => text.lastIndexOf(end, FIRST_SHOWN));
  return ends.find((end) => end > FIRST_SHOWN / 2) ?? FIRST_SHOWN;
}

export function FileText({ text, look = "plain" }: { text: string; look?: "boxed" | "plain" | "old" }) {
  const [all, setAll] = useState(false);
  const words = useRef<HTMLParagraphElement>(null);
  const cut = all ? text.length : cutOf(text);
  return (
    <div className={classes(look === "boxed" && styles.boxed, look === "old" && styles.old)}>
      <p ref={words} tabIndex={-1} className={typeLook("body", styles.words)}>
        {text.slice(0, cut)}
      </p>
      {cut < text.length && (
        <Button
          variant="secondary"
          words
          size="small"
          className={styles.all}
          onClick={() => {
            setAll(true);
            // Its button goes, so the keyboard goes on from the text.
            words.current?.focus({ preventScroll: true });
          }}
        >
          {copy.showAll(pagesOf(text))}
        </Button>
      )}
    </div>
  );
}
