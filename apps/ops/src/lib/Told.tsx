// What came of a press, said over what a drawer holds. The press may be far below it, so it is brought into view.

import { Notice } from "@maneman/ui/Notice";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useEffect, useRef } from "react";
import styles from "./told.module.css";

export function Told({ tone, words }: { tone: "bad" | "warning"; words: string }) {
  const note = useRef<HTMLDivElement>(null);
  useEffect(() => {
    note.current?.scrollIntoView({ block: "nearest" });
  }, [words]);
  return (
    <div ref={note} className={styles.note}>
      <Notice tone={tone}>
        <span role="alert">{keptWhole(words)}</span>
      </Notice>
    </div>
  );
}
