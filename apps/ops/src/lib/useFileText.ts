// The words of a file as its box is given one: read in the browser, and nothing said of a file that another has
// replaced, or that was removed, before it was read.

import { useRef } from "react";

/** What an upload box's `onFile` hands the file to; `onText` hears its text, or null once it is removed. */
export function useFileText(onText: (text: string | null) => void): (file: File | null) => void {
  const latest = useRef<File | null>(null);
  return (file) => {
    latest.current = file;
    if (file === null) onText(null);
    else
      void file.text().then((text) => {
        if (latest.current === file) onText(text);
      });
  };
}
