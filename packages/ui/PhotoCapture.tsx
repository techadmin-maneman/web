// The one camera (./CameraFrame.tsx): one photograph to take, or several, a tile for each beneath the view. A
// photograph the caller wants looked at before it is used takes the view's place, with its way to use it or to take or
// choose another.
//
// The photograph is what the view showed at the press: the part of the camera's frame the screen drew, mirrored as the
// view was where the camera faces the person. The view holds that frame while the photograph is made, one press makes
// one photograph, and one still being made when the camera is closed is dropped. The camera is ./useCamera.ts, open only
// while its view is drawn.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ICONS } from "@maneman/brand/icons";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { Button } from "./Button.tsx";
import { CameraFrame, CameraScreen } from "./CameraFrame.tsx";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import { useCamera } from "./useCamera.ts";
import { useOneAtATime } from "./useOneAtATime.ts";
import { Shutter } from "./Shutter.tsx";
import { hiddenLook, VisuallyHidden } from "./VisuallyHidden.tsx";
import { states } from "./words.ts";
import styles from "./photo-capture.module.css";

/** One photograph to take. */
export interface Take {
  readonly key: string;
  /** Its tile's name: "Top". */
  readonly label: string;
  /** Over the view: what to frame. */
  readonly prompt: string;
  /** The outline a head is held in, the view around it dimmed. */
  readonly guide?: "head";
}

export interface PhotoCaptureWords {
  /** The dialog's name, read as it opens. */
  readonly title: string;
  /** The camera's view, for a screen reader. */
  readonly view: string;
  readonly shutter: string;
  readonly close: string;
  /** Take another, or choose another. */
  readonly again: string;
}

/** A photograph to look at before it is used. */
export interface Looking {
  readonly src: string;
  /** What it is, for a screen reader. */
  readonly alt: string;
  /** Over it: what to look for. */
  readonly check: string;
  /** Said in place of the check, where the caller found something to say: a photograph too dark to use well. */
  readonly note?: string | null;
  /** Above its answers: what using it agrees to, where using it is an agreement. */
  readonly agreement?: ReactNode;
  readonly use: string;
  readonly onUse: () => void;
}

/** The long side asked of the camera: room to keep the part the screen drew, before the photograph is made smaller. */
const CAMERA_LONG_SIDE = 1920;

function openFront(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: CAMERA_LONG_SIDE }, height: { ideal: CAMERA_LONG_SIDE } },
    audio: false,
  });
}

/** The part of the camera's frame the view draws, as `object-fit: cover` crops it, mirrored as the view is. */
function shownFrame(video: HTMLVideoElement): HTMLCanvasElement {
  const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight);
  const width = Math.round(video.clientWidth / scale);
  const height = Math.round(video.clientHeight / scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("this browser has no 2d canvas");
  context.translate(width, 0);
  context.scale(-1, 1);
  const left = Math.round((video.videoWidth - width) / 2);
  const top = Math.round((video.videoHeight - height) / 2);
  context.drawImage(video, left, top, width, height, 0, 0, width, height);
  return canvas;
}

function photoOf(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) reject(new Error("the photograph could not be encoded"));
        else resolve(blob);
      },
      "image/jpeg",
      0.92,
    );
  });
}

/** The view and its photograph: whether it has its first frame, whether one is being made, and the press. */
function useView(onTaken: (photo: Blob, key: string) => void, onRefused: (() => void) | undefined) {
  const [camera, reopen] = useCamera(openFront);
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [busy, once] = useOneAtATime();
  const drawn = useRef(false);
  const told = useRef({ onTaken, onRefused });
  useLayoutEffect(() => {
    told.current = { onTaken, onRefused };
  });
  useEffect(() => {
    drawn.current = true;
    return () => {
      drawn.current = false;
    };
  }, []);

  useEffect(() => {
    if (video.current !== null) video.current.srcObject = camera.state === "open" ? camera.stream : null;
    if (camera.state !== "open") setReady(false);
  }, [camera]);
  // A photograph being made was drawn already, so it lands before a refusal is told.
  useEffect(() => {
    if (camera.state === "refused" && !busy) told.current.onRefused?.();
  }, [camera, busy]);

  /** Makes the photograph `key` names: that is its name when it lands, though another is taken again meanwhile. */
  const take = (key: string) =>
    once(async () => {
      const shown = video.current;
      if (shown === null || !ready) return;
      shown.pause();
      try {
        const photo = await photoOf(shownFrame(shown));
        if (drawn.current) told.current.onTaken(photo, key);
      } finally {
        // Taken off the page meanwhile, or its stream gone, there is nothing to play, and that is no fault.
        shown.play().catch(() => undefined);
      }
    });

  return { camera, reopen, video, ready, setReady, busy, take };
}

/** A tile for each photograph: taken, its picture and a tick, and pressed it is taken again; the one now; those to come. */
function Tiles(props: {
  readonly takes: readonly Take[];
  readonly taken: Readonly<Record<string, string | null>>;
  readonly now: string | undefined;
  readonly again: string;
  readonly onAgain: (key: string) => void;
}) {
  return (
    <ul className={styles.tiles}>
      {props.takes.map(({ key, label }) => {
        const picture = props.taken[key];
        return (
          <li key={key} className={styles.tile} aria-current={key === props.now ? "step" : undefined}>
            {picture === undefined ? (
              <VisuallyHidden>{label}</VisuallyHidden>
            ) : (
              <button
                type="button"
                className={styles.taken}
                aria-label={`${props.again}, ${label}`}
                onClick={() => {
                  props.onAgain(key);
                }}
              >
                {picture !== null && <img className={classes(styles.small, NOT_RECORDED)} src={picture} alt="" />}
                <span className={styles.tick}>
                  <Icon d={ICONS.tick} size="xs" />
                </span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface CameraProps {
  readonly takes: readonly Take[];
  readonly taken?: Readonly<Record<string, string | null>> | undefined;
  readonly words: PhotoCaptureWords;
  readonly title?: ReactNode;
  readonly end?: ((stream: MediaStream | null) => ReactNode) | undefined;
  readonly refused?: { readonly line: string; readonly retry: string } | undefined;
  readonly done?: { readonly label: string; readonly onDone: () => void } | undefined;
  readonly className?: string | undefined;
  readonly onTaken: (photo: Blob, key: string) => void;
  readonly onRefused?: (() => void) | undefined;
  readonly onAgain: (key: string | null) => void;
  readonly onClose: () => void;
}

const NONE = {};

/** The camera's view, the tiles where there are several, and the shutter, which waits for the camera's first frame. */
function Camera({ takes, taken = NONE, words, ...props }: CameraProps) {
  const now = takes.find(({ key }) => !(key in taken));
  const last = takes.findLast(({ key }) => key in taken);
  const view = useView(props.onTaken, props.onRefused);
  const { camera, ready, busy } = view;
  const refused = camera.state === "refused" ? props.refused : undefined;

  const foot = (
    <div className={styles.foot}>
      {takes.length > 1 && (
        <Tiles takes={takes} taken={taken} now={now?.key} again={words.again} onAgain={props.onAgain} />
      )}
      <div className={styles.bar}>
        {last !== undefined && (
          <Button
            variant="onNavy"
            size="action"
            onClick={() => {
              if (!busy) props.onAgain(last.key);
            }}
          >
            {words.again}
          </Button>
        )}
        {now === undefined && props.done !== undefined ? (
          <Button variant="gold" size="action" className={styles.middle} onClick={props.done.onDone}>
            {props.done.label}
          </Button>
        ) : (
          <Shutter
            className={styles.middle}
            label={words.shutter}
            disabled={!ready || now === undefined}
            saving={busy}
            onTake={() => {
              if (now !== undefined) void view.take(now.key);
            }}
          />
        )}
      </div>
    </div>
  );

  return (
    <CameraScreen
      closeLabel={words.close}
      title={props.title}
      end={props.end?.(camera.state === "open" ? camera.stream : null)}
      prompt={refused === undefined ? now?.prompt : null}
      foot={foot}
      onClose={props.onClose}
    >
      <video
        ref={view.video}
        className={styles.live}
        autoPlay
        muted
        playsInline
        aria-label={words.view}
        onLoadedData={() => {
          view.setReady(true);
        }}
      />
      {now?.guide === "head" && refused === undefined && <div className={styles.guide} aria-hidden="true" />}
      <p className={hiddenLook} role="status">
        {!ready && camera.state !== "refused" ? states.loading : ""}
      </p>
      {refused !== undefined && (
        <div className={styles.refused} role="alert">
          <p className={typeLook("body", styles.line)}>{refused.line}</p>
          <Button variant="onNavy" size="action" onClick={view.reopen}>
            {refused.retry}
          </Button>
        </div>
      )}
    </CameraScreen>
  );
}

/** The photograph, to use or to take or choose again. */
function Still({ looking, words, ...props }: CameraProps & { readonly looking: Looking }) {
  const { note = null, agreement = null } = looking;
  return (
    <CameraScreen
      closeLabel={words.close}
      prompt={note ?? looking.check}
      told={note !== null}
      onClose={props.onClose}
      foot={
        <div className={styles.answers}>
          {agreement !== null && <p className={typeLook("caption", styles.agreement)}>{agreement}</p>}
          <Button
            variant="onNavy"
            size="action"
            onClick={() => {
              props.onAgain(null);
            }}
          >
            {words.again}
          </Button>
          <Button variant="gold" size="action" onClick={looking.onUse}>
            {looking.use}
          </Button>
        </div>
      }
    >
      <img className={classes(styles.still, NOT_RECORDED)} src={looking.src} alt={looking.alt} />
    </CameraScreen>
  );
}

/**
 * The camera, and in its place the photograph `looking` holds, where the caller wants it looked at. `taken` is what the
 * caller has of `takes`, each its picture, or null while there is none to show; the first not in it is the one to take
 * now. `onAgain` is a photograph to take again, by its key, or null for the one being looked at. `onRefused` is the
 * camera refused or missing, for a caller with another way; one with none gives the words, `refused`.
 */
export function PhotoCapture({ looking = null, ...props }: CameraProps & { readonly looking?: Looking | null }) {
  return (
    <CameraFrame
      label={props.words.title}
      part={looking === null ? "camera" : "still"}
      className={props.className}
      onClose={props.onClose}
    >
      {looking === null ? <Camera {...props} /> : <Still {...props} looking={looking} />}
    </CameraFrame>
  );
}
