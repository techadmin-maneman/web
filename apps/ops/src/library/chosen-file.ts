// The file chosen to add or to replace with: read here as it is chosen, uploaded once however often it is sent, and what
// it was refused for, said on its box.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Failure } from "@maneman/web-kit/refusal";
import { evenedText, FILE_BYTES_AT_MOST, NAME_AT_MOST, textRefusal } from "@rules/policy/library.ts";
import { useRef, useState } from "react";
import { libraryApi, type Answered, type Filed } from "./library-api.ts";
import { readFile } from "./read-file.ts";
import { Unreadable, type LeftOut } from "./unreadable.ts";

/** Why a file is refused: `too_long` with its text, `twice` with the item that has the same words. */
export type FileRefusal =
  | { readonly why: "empty" | "too_big" | "failed" | Unreadable["why"] }
  | { readonly why: "too_long"; readonly text: string }
  | { readonly why: "twice"; readonly item: string | null };

interface Read {
  readonly name: string;
  readonly text: string;
  readonly leftOut: readonly LeftOut[];
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** What its upload is known by. */
  readonly key: string;
}

export type Chosen =
  | { readonly state: "none" | "reading" }
  | ({ readonly state: "read" } & Read)
  | { readonly state: "refused"; readonly refusal: FileRefusal };

const NONE: Chosen = { state: "none" };
const refusedFor = (refusal: FileRefusal): Chosen => ({ state: "refused", refusal });

async function readChosen(file: File): Promise<Chosen> {
  if (file.size > FILE_BYTES_AT_MOST) return refusedFor({ why: "too_big" });
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { text: raw, leftOut } = await readFile(bytes);
    const text = evenedText(raw);
    const why = textRefusal(text);
    if (why !== null) return refusedFor(why === "too_long" ? { why, text } : { why });
    return { state: "read", name: file.name, text, leftOut, bytes, key: crypto.randomUUID() };
  } catch (error) {
    // Its reader did not load, or the file moved since it was chosen: not the file's own fault.
    return refusedFor({ why: error instanceof Unreadable ? error.why : "failed" });
  }
}

/** "washing-and_drying.pdf" is "Washing and drying": a name to start from. */
export function nameFrom(fileName: string): string {
  const words = fileName
    .replace(/\.[^.]*$/, "")
    .replace(/[-_\s]+/g, " ")
    .trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, NAME_AT_MOST).trim();
}

/** The refusal of the file in a call's failure; null where something else was refused. */
function fileRefusalIn({ code, fields = [] }: Failure): FileRefusal | null {
  if (code !== "invalid_request" || !fields.includes("text.twice")) return null;
  const item = fields.find((field) => field.startsWith("item."));
  return { why: "twice", item: item?.slice("item.".length) ?? null };
}

export function useChosenFile() {
  const [chosen, setChosen] = useState<Chosen>(NONE);
  const latest = useRef<File | null>(null);
  /** Whether it is on its way: its box takes no other until that is answered. */
  const [sending, once] = useOneAtATime();
  const uploaded = useRef<{ readonly key: string; readonly id: string } | null>(null);

  const choose = (file: File | null) => {
    latest.current = file;
    setChosen(file === null ? NONE : { state: "reading" });
    if (file === null) return;
    void readChosen(file).then((read) => {
      // Another was chosen while this one was read.
      if (latest.current === file) setChosen(read);
    });
  };

  const uploadAndWrite = async (read: Read, write: (filed: Filed) => Promise<Answered>): Promise<Answered> => {
    if (uploaded.current?.key !== read.key) {
      const kept = await libraryApi.upload(read.name, read.bytes, read.key);
      if (!kept.ok) {
        if (kept.code === "invalid_request") setChosen(refusedFor({ why: "other" }));
        return kept;
      }
      uploaded.current = { key: read.key, id: kept.body.id };
    }
    const answer = await write({ file: uploaded.current.id, text: read.text });
    if (answer.ok) return answer;
    const refusal = fileRefusalIn(answer);
    if (refusal !== null) setChosen(refusedFor(refusal));
    if (answer.code === "invalid_request" && answer.fields.includes("file")) {
      // Its upload is gone: the next press uploads it again, under a key of its own.
      setChosen({ state: "read", ...read, key: crypto.randomUUID() });
    }
    return answer;
  };

  /** Uploads the file, if it is not up yet, then sends the write that takes it. */
  const send = async (read: Read, write: (filed: Filed) => Promise<Answered>): Promise<Answered> => {
    const came: { answer: Answered | null } = { answer: null };
    await once(async () => {
      came.answer = await uploadAndWrite(read, write);
    });
    if (came.answer === null) throw new Error("a file was sent while another was on its way");
    return came.answer;
  };

  return { chosen, sending, choose, send } as const;
}
export type ChosenFile = ReturnType<typeof useChosenFile>;
