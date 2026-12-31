// What a press that needs signal came to: what went is the passing message at the window's foot, and what did not stays
// beside what was pressed, with the API's reference, until the next press.

import { hush, say, type Said } from "@maneman/ui/say";
import { useEffect, useRef, useState } from "react";
import { NotDone, type Problem } from "../frame/NotDone.tsx";
import styles from "./close-out.module.css";

/** Brings what is said into view as it appears: the foot may cover it. */
const intoView = (said: HTMLElement | null) => {
  said?.scrollIntoView({ block: "nearest" });
};

export const Refused = ({ problem }: { readonly problem: Problem | null }) =>
  problem !== null && (
    <div className={styles.refused} ref={intoView}>
      <NotDone problem={problem} />
    </div>
  );

/** What the last press came to. Each press begins by taking both away; nothing is said once the page is left. */
export function useCame<P extends Problem>() {
  const [problem, setProblem] = useState<P | null>(null);
  const said = useRef<Said | null>(null);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return {
    problem,
    failed: setProblem,
    begin: () => {
      setProblem(null);
      if (said.current !== null) hush(said.current);
      said.current = null;
    },
    went: (words: string) => {
      if (here.current) said.current = say({ words });
    },
  };
}
