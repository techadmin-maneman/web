// What came of a press, said over what a drawer holds. The press may be far below it, so it is brought into view.

import { Notice } from "@maneman/ui/Notice";
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./told.module.css";

export function Told({
  tone,
  words,
  names,
}: {
  /** `info` is told as it goes on; the others stop a reader with what came of it. */
  tone: "bad" | "warning" | "info";
  words: string;
  /** What the words are about, before them: links to what still uses a file. */
  names?: ReactNode;
}) {
  const note = useRef<HTMLDivElement>(null);
  useEffect(() => {
    note.current?.scrollIntoView({ block: "nearest" });
  }, [words]);
  return (
    <div ref={note} className={styles.note}>
      <Notice tone={tone}>
        <span role={tone === "info" ? "status" : "alert"}>
          {names}
          {words}
        </span>
      </Notice>
    </div>
  );
}
