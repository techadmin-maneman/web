// One photograph on a screen of its own, as the brief draws the door's ("Door and flat number in the frame"): the door
// a no-show is sent with (../job/DoorScreen.tsx), or a patch that can't be serviced (../steps/CannotService.tsx). Taken
// as every photograph here is, from the back camera into a canvas, re-encoded, and kept on the phone, never in the
// gallery, until the outbox sends it with the close (./capture.ts, ../store/outbox.ts).

import { ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { Dialog } from "@maneman/ui/Dialog";
import { classes } from "@maneman/ui/classes";
import { ARRIVE } from "@maneman/ui/motion";
import { IconButton } from "@maneman/ui/IconButton";
import { Shutter } from "@maneman/ui/Shutter";
import { useCamera } from "@maneman/ui/useCamera";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useId, useRef, useState, type Ref } from "react";
import { onePhoto as copy } from "../content.ts";
import { StorageFull } from "../frame/Banners.tsx";
import { Unsaved } from "../frame/Unsaved.tsx";
import { captureFrame, openCamera, type Captured } from "./capture.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./one-photo.module.css";

/** What it is of: the screen's title, what to have in the frame, and what its picture is called. */
interface Words {
  readonly title: string;
  readonly prompt: string;
  readonly view: string;
}

/** The camera's picture, its frame and the prompt over it. */
function Picture(props: {
  readonly words: Words;
  readonly missed: boolean;
  readonly videoRef: Ref<HTMLVideoElement>;
  readonly onReady: () => void;
}) {
  return (
    <>
      {/* Muted and inline: a technician's phone never plays sound, and never goes full screen. */}
      <video
        className={styles.video}
        ref={props.videoRef}
        aria-label={props.words.view}
        autoPlay
        muted
        playsInline
        onLoadedMetadata={props.onReady}
      />
      <span className={styles.guide} aria-hidden="true" />
      <div className={styles.said}>
        <p className={typeLook("secondary", styles.prompt)} role={props.missed ? "alert" : undefined}>
          {props.missed ? copy.missed : props.words.prompt}
        </p>
      </div>
    </>
  );
}

/** `onTaken` keeps the photograph; where the phone would not, the technician is asked for it again. */
export function OnePhoto({
  words,
  onTaken,
  onCancel,
}: {
  readonly words: Words;
  readonly onTaken: (taken: Captured) => Promise<void>;
  readonly onCancel: () => void;
}) {
  // Over the screen that asked, so its heading takes the focus wherever it was.
  const heading = useCallback((element: HTMLHeadingElement | null) => {
    element?.focus({ preventScroll: true });
  }, []);
  const titleId = useId();
  const video = useRef<HTMLVideoElement | null>(null);
  const [camera, reopen] = useCamera(openCamera);
  const stream = camera.state === "open" ? camera.stream : null;
  const [ready, setReady] = useState(false);
  const [missed, setMissed] = useState(false);
  const [busy, once] = useOneAtATime();
  // The camera and the element arrive in either order, so the stream is attached whichever is last.
  const attach = useCallback(
    (element: HTMLVideoElement | null) => {
      video.current = element;
      setReady(false);
      if (element !== null && stream !== null) element.srcObject = stream;
    },
    [stream],
  );
  const take = () =>
    void once(async () => {
      if (video.current === null) return;
      try {
        await onTaken(await captureFrame(video.current));
      } catch {
        setMissed(true);
      }
    });
  return (
    <Dialog labelledBy={titleId} className={classes(styles.overlay, ARRIVE)} canClose onDismiss={onCancel}>
      {/* Why the photograph is not kept, which the app's own lines say beneath this screen. */}
      <StorageFull />
      <Unsaved />
      <div className={styles.screen} data-chrome="camera">
        <header className={styles.head}>
          <IconButton className={styles.close} d={ICONS.cross} label={copy.cancel} onClick={onCancel} />
          <h2 className={typeLook("section", styles.title)} id={titleId} ref={heading} tabIndex={-1}>
            {words.title}
          </h2>
        </header>
        <div className={styles.view}>
          {camera.state === "refused" ? (
            <div className={typeLook("body", styles.refused)}>
              <p role="alert">{copy.noCamera}</p>
              <Button variant="primary" size="action" onClick={reopen}>
                {copy.again}
              </Button>
            </div>
          ) : (
            <Picture
              words={words}
              missed={missed}
              videoRef={attach}
              onReady={() => {
                setReady(true);
              }}
            />
          )}
        </div>
        <div className={styles.foot} data-panel-foot="">
          <Shutter label={copy.shutter} disabled={camera.state === "refused" || !ready} saving={busy} onTake={take} />
        </div>
      </div>
    </Dialog>
  );
}
