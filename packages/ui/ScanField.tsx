// A label read in: typed, typed by a USB scanner (which ends with Enter), or read by the camera
// (docs/decisions/0162-scanning-labels.md), which opens only while the person reads with it (./QrCamera.tsx).

import { useActionIcon } from "./icon-actions.ts";
import { VERBS } from "@maneman/brand/action-icons";
import { useState } from "react";
import { Button } from "./Button.tsx";
import { Field, TextInput } from "./Field.tsx";
import { QrCamera, type CameraWords } from "./QrCamera.tsx";
import { scanned } from "./scanned.ts";
import styles from "./scan-field.module.css";

export interface ScanWords extends CameraWords {
  readonly label: string;
  readonly add: string;
  readonly camera: string;
  readonly stop: string;
}

export function ScanField({
  words,
  onScan,
  className,
}: {
  words: ScanWords;
  onScan: (label: string) => void;
  className?: string;
}) {
  const [typed, setTyped] = useState("");
  const [reading, setReading] = useState(false);
  const addIcon = useActionIcon(VERBS.add);
  const scanIcon = useActionIcon(reading ? VERBS.close : VERBS.scan);
  const add = (text: string) => {
    const label = scanned(text);
    if (label === "") return;
    onScan(label);
    setTyped("");
  };
  return (
    <div className={className}>
      <Field label={words.label}>
        {(control) => (
          <TextInput
            {...control}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              add(typed);
            }}
          />
        )}
      </Field>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="small"
          disabled={scanned(typed) === ""}
          icon={addIcon}
          onClick={() => {
            add(typed);
          }}
        >
          {words.add}
        </Button>
        <Button
          variant="secondary"
          size="small"
          aria-pressed={reading}
          icon={scanIcon}
          onClick={() => {
            setReading(!reading);
          }}
        >
          {reading ? words.stop : words.camera}
        </Button>
      </div>
      {reading && (
        <QrCamera
          words={words}
          onRead={(text) => {
            setReading(false);
            add(text);
          }}
        />
      )}
    </div>
  );
}
