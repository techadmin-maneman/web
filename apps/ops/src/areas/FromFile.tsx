// Settings › Areas' file of pincodes (./Served.tsx): read, its new pincodes added or its changes saved, and let go of with
// all that waits on it, so nothing is sent from a file its box no longer names. What it shows is ./ServedParts.tsx.

import { useRef, useState } from "react";
import type { AreaChange, ServedPincode } from "../api.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useFileText } from "../lib/useFileText.ts";
import { readServiceAreaCsv } from "./csv.ts";
import { addFromFile } from "./OpenCity.tsx";
import {
  changesIn,
  fileDraft,
  fileNeighbourhoodsRefused,
  readUpload,
  uploadRefusal,
  type Upload,
} from "./served-draft.ts";
import { UploadFile } from "./ServedParts.tsx";
import type { useAreaSaves } from "./useAreaSaves.ts";

/** The file being put in. Each step's buttons go with it: the keyboard goes on from the box a file is chosen in. */
export function useUpload() {
  const [{ upload, picks }, setState] = useState<{ upload: Upload | null; picks: number }>({ upload: null, picks: 0 });
  // Every press of its save, since each works its changes out again.
  const applied = useRef(new WeakSet<readonly AreaChange[]>());
  const goOn = () => {
    if (upload !== null) goOnFrom(() => document.querySelector("[aria-labelledby=area-upload] input[type=file]"));
  };
  return {
    upload,
    /** How many files have been let go of: each leaves an empty box in its place. */
    picks,
    apply: (changes: readonly AreaChange[]) => {
      applied.current.add(changes);
    },
    /** Whether changes being saved, asked or refused are a file's, not a pincode's. */
    isOfFile: (changes: readonly AreaChange[]) => applied.current.has(changes),
    /** `from`: the step whose answer it is, so a file chosen since stays. */
    setUpload: (next: Upload | null, from?: Upload | null) => {
      setState((was) => (from !== undefined && was.upload !== from ? was : { ...was, upload: next }));
      goOn();
    },
    /** The file saved or cancelled, and its box with it. One still being read has shown nothing yet, and stays. */
    clear: () => {
      setState((was) => (was.upload === null ? was : { upload: null, picks: was.picks + 1 }));
      goOn();
    },
  };
}

/** A file of pincodes read and its changes shown, then its new pincodes added or its changes saved. */
export function FromFile(props: {
  pincodes: readonly ServedPincode[];
  uploads: ReturnType<typeof useUpload>;
  onAdded: (rows: readonly ServedPincode[]) => void;
  saves: ReturnType<typeof useAreaSaves>;
}) {
  const { pincodes, saves } = props;
  const { upload, setUpload, picks, clear, apply, isOfFile } = props.uploads;
  /** The file gone, or another in its place: what its changes were asked or refused goes with it. */
  const putAside = () => {
    saves.putAside(isOfFile);
  };
  const file = useFileText((text) => {
    if (text === null) {
      setUpload(null);
      putAside();
      return;
    }
    const read = readServiceAreaCsv(text);
    const refused = read.ok ? fileNeighbourhoodsRefused(read.rows) : uploadRefusal(read);
    if (read.ok && refused === null) setUpload(readUpload(pincodes, read.rows));
    else setUpload({ step: "failed", says: refused ?? "" });
  });
  return (
    <UploadFile
      upload={upload}
      picks={picks}
      file={file}
      pincodes={pincodes}
      saving={saves.out.some(isOfFile)}
      held={saves.out.length > 0}
      onAdd={async (lines, adds) => {
        const done = await addFromFile(pincodes, lines, adds);
        props.onAdded(done.added);
        setUpload(done.upload, upload);
      }}
      onApply={(rows) => {
        const changes = changesIn(pincodes, fileDraft(pincodes, rows));
        apply(changes);
        if (changes.length > 0) saves.commit(changes);
        // A colleague has made every one of them since: the file has none left, and says so.
        else if (upload?.step === "read") setUpload({ ...upload, rows: [] });
      }}
      onCancel={() => {
        clear();
        putAside();
      }}
    />
  );
}
