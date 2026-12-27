// The back camera reading a QR code (docs/decisions/0162-scanning-labels.md), open only while it is drawn: each frame is
// read, in a worker (./qr-decoder.ts), until a code is found. The code found is named under its tick for a moment before
// `onRead` has it, so a person sees which label was read; ./ScanField.tsx is the box a label may be typed in as well.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useEffect, useRef, useState } from "react";
import { Button } from "./Button.tsx";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { qrDecoder } from "./qr-decoder.ts";
import { scanned } from "./scanned.ts";
import { typeLook } from "./type.ts";
import { useCamera } from "./useCamera.ts";
import styles from "./qr-camera.module.css";

export interface CameraWords {
  readonly opening: string;
  readonly refused: string;
  readonly retry: string;
}

/** The widest a frame is read at: enough for a label held close, and quick on any phone. */
const READ_WIDTH = 640;

/** How long between frames read. */
const EVERY_MS = 150;

/** How long the code read stands under its tick before it is handed over. */
const SHOWN_MS = 600;

/** The buzz a phone gives as it reads one; an iPhone's browser has none. */
const BUZZ_MS = 30;

/** The back camera, as a label is held up to it. */
const openBackCamera = () =>
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });

const buzz = () => {
  if (typeof navigator.vibrate === "function") navigator.vibrate(BUZZ_MS);
};

/**
 * A code found, held while it is shown, then given to `onRead` once. A camera closed in that moment gives nothing: what
 * closed it may be the opposite answer, as "No label on it" is (./ScanField.tsx's own Stop takes what `onSeen` heard).
 */
function useFound(onRead: (text: string) => void): readonly [string | null, (text: string) => void] {
  const [found, setFound] = useState<string | null>(null);
  const read = useRef(onRead);
  useEffect(() => {
    read.current = onRead;
  }, [onRead]);
  useEffect(() => {
    if (found === null) return;
    const timer = window.setTimeout(() => {
      read.current(found);
    }, SHOWN_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [found]);
  return [found, setFound];
}

interface Reads {
  readonly onRead: (text: string) => void;
  /** Hears a code as it is found, before it has been shown and `onRead` has it. */
  readonly onSeen?: ((text: string) => void) | undefined;
  readonly takes?: ((text: string) => boolean) | undefined;
}

/** The camera, each frame read as it is open: what it is doing, the code found, and a way to ask for it again. */
function useReader({ onRead, onSeen, takes }: Reads) {
  const video = useRef<HTMLVideoElement>(null);
  const take = useRef(takes);
  const seen = useRef(onSeen);
  const [found, setFound] = useFound(onRead);
  const [camera, reopen] = useCamera(openBackCamera);
  // A reader that did not start, which the label is typed past as it is with no camera.
  const [broken, setBroken] = useState(false);
  // Asked for again after a refusal: its button waits where it is until the camera answers.
  const [again, setAgain] = useState(false);
  const state = broken ? "refused" : camera.state;
  useEffect(() => {
    take.current = takes;
    seen.current = onSeen;
  }, [takes, onSeen]);
  useEffect(() => {
    if (camera.state !== "open") return;
    setAgain(false);
    let live = true;
    let timer = 0;
    const decoder = qrDecoder();
    const refuse = () => {
      if (live) setBroken(true);
    };
    const open = async () => {
      const element = video.current;
      if (!live || element === null) return;
      element.srcObject = camera.stream;
      await element.play();
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const frame = async () => {
        if (!live || context === null) return;
        if (element.videoWidth > 0) {
          const scale = Math.min(1, READ_WIDTH / element.videoWidth);
          canvas.width = Math.round(element.videoWidth * scale);
          canvas.height = Math.round(element.videoHeight * scale);
          context.drawImage(element, 0, 0, canvas.width, canvas.height);
          // A decoder closed with the camera answers no more, so nothing is read after it closes.
          const text = await decoder.read(context.getImageData(0, 0, canvas.width, canvas.height));
          if (text !== null && text !== "" && (take.current?.(text) ?? true)) {
            buzz();
            seen.current?.(text);
            setFound(text);
            return;
          }
        }
        timer = window.setTimeout(() => void frame().catch(refuse), EVERY_MS);
      };
      await frame();
    };
    open().catch(refuse);
    return () => {
      live = false;
      window.clearTimeout(timer);
      decoder.close();
    };
  }, [camera, setFound]);
  const askAgain = () => {
    setAgain(true);
    setBroken(false);
    reopen();
  };
  return { video, found, state, asking: state === "opening" && again, askAgain };
}

/**
 * `takes`: whether to take a code read; one it does not take leaves the camera reading, as the label already in hand held
 * up again. `aim`: the words beneath the frame, where a label is held, as the technician's hair patch step has them.
 */
export function QrCamera({
  words,
  aim,
  ...reads
}: Reads & {
  words: CameraWords;
  aim?: string;
}) {
  const { video, found, state, asking, askAgain } = useReader(reads);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state !== "refused") return;
    // Its words, then its button: they are under the picture, which may be all a phone has room for.
    for (const said of root.current?.querySelectorAll('[role="alert"], button') ?? [])
      said.scrollIntoView({ block: "nearest" });
  }, [state]);
  return (
    <div ref={root} className={styles.camera}>
      <div className={styles.view}>
        <video ref={video} className={styles.video} muted playsInline aria-hidden="true" />
        {state !== "refused" && (
          <>
            <span className={classes(styles.frame, found !== null && styles.read)} aria-hidden="true">
              {found !== null && <Icon d={ACTION_ICONS.check} size="lg" />}
            </span>
            {found === null && aim !== undefined && <span className={typeLook("secondary", styles.aim)}>{aim}</span>}
          </>
        )}
        {found !== null && (
          <p className={classes(typeLook("secondary", styles.aim), styles.name)} role="status">
            {scanned(found)}
          </p>
        )}
      </div>
      {state === "opening" && !asking && <p className={typeLook("secondary", styles.note)}>{words.opening}</p>}
      {state === "refused" && (
        <p className={typeLook("secondary", styles.note)} role="alert">
          {words.refused}
        </p>
      )}
      {(state === "refused" || asking) && (
        <Button
          className={styles.retry}
          variant="secondary"
          size="small"
          busy={asking}
          busyLabel={words.opening}
          onClick={askAgain}
        >
          {words.retry}
        </Button>
      )}
    </div>
  );
}
