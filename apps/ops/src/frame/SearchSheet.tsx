// The console's search on a phone, a sheet of its own (./Search.tsx, which loads it when it is opened).

import { Drawer } from "@maneman/ui/Drawer";
import { SearchMenu } from "@maneman/ui/SearchMenu";
import { useEffect, useRef, useState } from "react";
import { shell } from "../content.ts";
import { useResults } from "./search-results.ts";
import styles from "./search.module.css";

const words = shell.palette;

/** The results stand beneath the box. */
export function SearchSheet({ onClose }: { readonly onClose: () => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const { groups, state } = useResults(text, onClose);
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <Drawer tall titleId="search-sheet" title={shell.search} onClose={onClose}>
      <SearchMenu
        className={styles.sheet}
        label={words.label}
        value={text}
        onChange={setText}
        groups={groups}
        none={words.none}
        state={state}
        inputRef={box}
        open
      />
    </Drawer>
  );
}
