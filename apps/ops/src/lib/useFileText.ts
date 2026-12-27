// The words of a file as its box is given one: read in the browser, and nothing said of a file that another has
// replaced, or that was removed, before it was read. From the moment a file is given, the one before it is gone: the box
// names the new one, so the form has nothing to send until that is read.

import { useRef, useState } from "react";

interface FileText {
  /** What an upload box's `onFile` hands the file to. */
  readonly onFile: (file: File | null) => void;
  readonly reading: boolean;
  /** The browser could not read it, as one moved, locked or kept online while there is no signal. */
  readonly unread: boolean;
}

/** `onText` hears null as a file is given or removed, then the text of the one given. */
export function useFileText(onText: (text: string | null) => void): FileText {
  const latest = useRef<File | null>(null);
  const [state, setState] = useState<"still" | "reading" | "unread">("still");
  const onFile = (file: File | null) => {
    latest.current = file;
    onText(null);
    setState(file === null ? "still" : "reading");
    file?.text().then(
      (text) => {
        if (latest.current !== file) return;
        setState("still");
        onText(text);
      },
      () => {
        if (latest.current === file) setState("unread");
      },
    );
  };
  return { onFile, reading: state === "reading", unread: state === "unread" };
}
