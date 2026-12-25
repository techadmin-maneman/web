// A file to choose or to drop, in the one upload box: a dashed line round what to choose, the browser's own file box
// unseen over it, so a press, the keyboard or a file let go over it answers as the browser's does. Once chosen, the
// file stands in it by its name and size with Remove at its end, and a press on it chooses another. Its styles are in
// ./file-pick.module.css; what is wrong with a file is said by its ./Field.tsx, as with any box.
//
//   <Field label={copy.file} error={refused}>
//     {(control) => <FilePick {...control} accept=".csv" onFile={readIt} />}
//   </Field>

import { useId, useRef, useState, type DragEvent, type InputHTMLAttributes } from "react";
import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { fileSize } from "@maneman/web-kit/figures";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { IconButton } from "./IconButton.tsx";
import { Spinner } from "./Spinner.tsx";
import { strong, typeLook } from "./type.ts";
import { files } from "./words.ts";
import styles from "./file-pick.module.css";

/** The letters of a name's end that stay in view: ".csv" and the few before it, which tell two files apart. */
const END = 9;

const letters = new Intl.Segmenter("en-IN");

/** A file's name, cut at its middle where it is longer than its line, so its end stays in view. */
function FileName({ name }: { readonly name: string }) {
  const each = Array.from(letters.segment(name), ({ segment }) => segment);
  const end = each.slice(-END).join("").trimStart();
  return (
    <span className={typeLook("secondary", classes(strong, styles.name))}>
      <span className={styles.start} data-cut-middle>
        {name.slice(0, name.length - end.length)}
      </span>
      <span className={styles.end}>{end}</span>
    </span>
  );
}

const bringsAFile = (event: DragEvent): boolean => event.dataTransfer.types.includes("Files");

export function FilePick({
  words = files.choose,
  reading = false,
  onFile,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "multiple" | "onChange"> & {
  /** What to choose, on the box: "Choose a CSV". */
  readonly words?: string;
  /** The file chosen is being read or stored. */
  readonly reading?: boolean;
  /** The file chosen, or null once it is removed. */
  readonly onFile: (file: File | null) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Pick<File, "name" | "size"> | null>(null);
  const [over, setOver] = useState(false);
  const heldId = useId();
  const take = (file: File | null) => {
    setChosen(file === null ? null : { name: file.name, size: file.size });
    onFile(file);
  };
  return (
    <span
      className={classes(typeLook("body", styles.box), chosen !== null && styles.held, over && styles.over, className)}
    >
      {chosen === null ? (
        <>
          <Icon d={ACTION_ICONS.upload} size="md" />
          <span aria-hidden="true">{words}</span>
        </>
      ) : (
        <>
          {reading ? <Spinner size="md" /> : <Icon d={ACTION_ICONS.fileText} size="md" />}
          <span id={heldId} className={styles.file}>
            <FileName name={chosen.name} />{" "}
            <span className={typeLook("caption", styles.size)}>{fileSize(chosen.size)}</span>
          </span>
        </>
      )}
      <input
        {...rest}
        ref={box}
        type="file"
        className={styles.input}
        aria-describedby={classes(rest["aria-describedby"], chosen !== null && heldId) || undefined}
        aria-busy={reading || undefined}
        onClick={(event) => {
          // A browser says nothing of the same file chosen again, as one mended since it was refused is.
          event.currentTarget.value = "";
        }}
        onDragEnter={(event) => {
          setOver(bringsAFile(event));
        }}
        onDragLeave={() => {
          setOver(false);
        }}
        onDrop={(event) => {
          setOver(false);
          if (bringsAFile(event)) event.currentTarget.value = "";
        }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) take(file);
        }}
      />
      {chosen !== null && (
        <IconButton
          d={VERBS.delete}
          label={files.remove}
          aria-describedby={heldId}
          disabled={rest.disabled}
          onClick={() => {
            if (box.current !== null) box.current.value = "";
            take(null);
            box.current?.focus();
          }}
        />
      )}
    </span>
  );
}
