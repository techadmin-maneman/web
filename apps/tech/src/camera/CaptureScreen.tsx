// The before and after photographs (docs/prompts/tech-redesign.md, "Photos"; docs/decisions/0244-the-visit-engine.md):
// a camera screen of its own, five angles with a head-shape guide and each angle's prompt, the angle to take outlined
// in brass, Retake, the torch and Compare. Frames go from the camera to a canvas and into
// IndexedDB, never the gallery, and wait there until the outbox has uploaded them (./capture.ts, ../store/outbox.ts).

import { ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { IconButton } from "@maneman/ui/IconButton";
import { Shutter } from "@maneman/ui/Shutter";
import { Tile } from "@maneman/ui/Tile";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useCamera } from "@maneman/ui/useCamera";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Angle, Phase } from "../api.ts";
import { capture as copy, visit as visitCopy } from "../content.ts";
import { CameraStorageFull } from "../frame/Banners.tsx";
import { JobFailed } from "../frame/JobFailed.tsx";
import { Loading } from "../frame/States.tsx";
import { ANGLES, anglesRefused, anglesTaken, type TakenAngle } from "../lib/sets.ts";
import { buzz } from "../lib/haptics.ts";
import { useScreen } from "../lib/useScreen.ts";
import { leaveFor } from "../route.ts";
import { useStep } from "../steps/index.ts";
import { isStorageFull, onStorageFull } from "../store/db.ts";
import { events as queuedEvents, frames as keptFrames, keepFrame, onChange } from "../store/outbox.ts";
import { BlankFrame, captureFrame, openCamera } from "./capture.ts";
import { FramingGuide } from "./FramingGuide.tsx";
import { removeFrame } from "./remove-frame.ts";
import { Torch } from "./Torch.tsx";
import { useThumbnails } from "./useThumbnails.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./capture.module.css";
import { theirs } from "../lang/index.ts";

/** Why a refused set is open again: the angles still to take again, or the set as a whole. Null once nothing is. */
function refusalNotice(refused: readonly Angle[], taken: readonly TakenAngle[]): string | null {
  if (refused.length === 0) return copy.refusedSet;
  const stillToTake = refused.filter((angle) => !taken.some((one) => one.angle === angle));
  if (stillToTake.length === 0) return null;
  return copy.refusedPhotos(stillToTake.map((angle) => copy.angles[angle].toLowerCase()));
}

type LastVisit = { readonly date: string; readonly technician: string | null } | null;

/** What Compare names: the visit before photographs are set beside, by its day and who did it; the before set after. */
function compareLabel(phase: Phase, last: LastVisit): string {
  if (phase === "after" || last === null) return copy.compareWith[phase];
  return copy.compareWithVisit(plainDate(last.date), last.technician === null ? null : theirs(last.technician));
}

/** The label over the photograph compared with: whose it is and the angle, "12 Oct, Imran K. · top". */
function comparedLabel(phase: Phase, last: LastVisit, angle: Angle): string {
  const whose =
    phase === "after" || last === null
      ? copy.comparedWith[phase]
      : copy.visitOf(plainDate(last.date), last.technician === null ? null : theirs(last.technician));
  return copy.compared(whose, copy.angles[angle].toLowerCase());
}

/** Why a set ops sent back is open again, as they said it; null for a set not sent back. */
const sentBackNotice = (sentBack: string | null): string | null =>
  sentBack === null ? null : visitCopy.sentBack(theirs(sentBack));

/**
 * While the phone has no room for another photograph, a red bar says so. The shutter stays: the phone learns it has
 * room again only by keeping a photograph.
 */
function FullBar() {
  const [full, setFull] = useState(isStorageFull);
  useEffect(() => onStorageFull(setFull), []);
  return full && <CameraStorageFull className={typeLook("secondary", styles.alertBar)} />;
}

/**
 * The frames already taken: a capture interrupted resumes, and a refused set keeps what reached us. Read again as the
 * phone's store changes, since one removed is put back by a message; the angles refused are as they were on opening.
 */
function useTaken(id: string, phase: Phase) {
  const [taken, setTaken] = useState<readonly TakenAngle[]>([]);
  const [refusedAngles, setRefusedAngles] = useState<readonly Angle[]>([]);
  useEffect(() => {
    let reads = 0;
    const read = () => {
      reads += 1;
      const mine = reads;
      Promise.all([keptFrames(), queuedEvents()]).then(
        ([held, queued]) => {
          if (reads < 0) return;
          if (mine === 1) setRefusedAngles(anglesRefused(held, id, phase));
          if (mine === reads) setTaken(anglesTaken(held, queued, id, phase));
        },
        () => {
          // A store that will not open holds nothing taken: the capture starts at the first angle.
        },
      );
    };
    read();
    const stop = onChange(read);
    return () => {
      reads = -1;
      stop();
    };
  }, [id, phase]);
  return { taken, setTaken, refusedAngles };
}

/** A camera that would not open: asked for again, or the set goes without its photographs, and ops are told. */
function NoCamera(props: { busy: boolean; onRetry: () => void; onWithout: () => void }) {
  return (
    <div className={styles.unavailable} role="alert">
      <p className={typeLook("section", styles.unavailableTitle)}>{copy.unavailableTitle}</p>
      <p className={typeLook("secondary", styles.unavailableLine)}>{copy.unavailable}</p>
      <Button variant="primary" size="action" onClick={props.onRetry}>
        {copy.retry}
      </Button>
      <Button variant="secondary" size="action" busy={props.busy} onClick={props.onWithout}>
        {copy.withoutPhotos}
      </Button>
    </div>
  );
}

/** The five angles in a strip: each taken one's picture, the one to take in brass, a tap to take one again. */
function Tiles(props: {
  taken: readonly TakenAngle[];
  now: Angle | undefined;
  pictures: ReadonlyMap<string, string>;
  onRetake: (frameId: string) => void;
}) {
  return (
    <ul className={styles.tiles}>
      {ANGLES.map((name) => {
        const one = props.taken.find((each) => each.angle === name);
        const frameId = one?.frameId ?? null;
        const picture = frameId === null ? undefined : props.pictures.get(frameId);
        // Bare, as the design draws them: the angle is for a screen reader alone.
        const label = <VisuallyHidden>{copy.angles[name]}</VisuallyHidden>;
        return (
          <li className={styles.tile} key={name} data-state={tileState(name, props.taken, props.now)}>
            {picture !== undefined && <img className={styles.tilePicture} src={picture} alt="" />}
            {frameId === null || one?.sending === true ? (
              label
            ) : (
              <Tile
                className={styles.tileRetake}
                aria-label={copy.retakeAngle(copy.angles[name])}
                onClick={() => {
                  props.onRetake(frameId);
                }}
              >
                {label}
              </Tile>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A tile is taken, the one to take now, or still to take. */
function tileState(name: Angle, taken: readonly TakenAngle[], now: Angle | undefined): "done" | "now" | "todo" {
  if (taken.some((one) => one.angle === name)) return "done";
  return name === now ? "now" : "todo";
}

/**
 * The photograph the angle to take is compared with, from the API (../../../../src/routes/tech/jobs.routes.ts): shown
 * as a choice only once it has loaded, so with no signal, or none to compare with, Compare does not show.
 */
function Compare(props: {
  id: string;
  phase: Phase;
  angle: Angle | undefined;
  on: boolean;
  last: LastVisit;
  onLoad: (url: string | null) => void;
}) {
  if (props.angle === undefined) return null;
  const url = `/api/tech/jobs/${props.id}/compare/${props.phase}/${props.angle}`;
  return (
    <>
      <img
        key={url}
        className={props.on ? styles.compare : styles.compareHidden}
        src={url}
        alt={copy.compareImage[props.phase](copy.angles[props.angle])}
        onLoad={() => {
          props.onLoad(url);
        }}
        onError={() => {
          props.onLoad(null);
        }}
      />
      {props.on && (
        <>
          <p className={styles.compared}>{comparedLabel(props.phase, props.last, props.angle)}</p>
          <p className={styles.comparedNow}>{copy.now}</p>
        </>
      )}
    </>
  );
}

/** What the camera sees, the angle's guide over it, the photograph compared with, and the angle's prompt. */
function LiveView(props: {
  attach: (element: HTMLVideoElement | null) => void;
  onReady: () => void;
  compare: { id: string; phase: Phase; angle: Angle | undefined; on: boolean; last: LastVisit };
  onCompareLoad: (url: string | null) => void;
  prompt: string | null;
  missed: boolean;
}) {
  return (
    <>
      {/* Muted and inline: a technician's phone never plays sound, and never goes full screen. */}
      <video className={styles.view} ref={props.attach} autoPlay muted playsInline onLoadedMetadata={props.onReady} />
      <FramingGuide angle={props.compare.angle ?? "front"} />
      <Compare {...props.compare} onLoad={props.onCompareLoad} />
      {props.prompt !== null && (
        <p className={typeLook("secondary", styles.prompt)} role={props.missed ? "alert" : undefined}>
          {props.prompt}
        </p>
      )}
    </>
  );
}

/** Compare, under the head once there is a photograph to compare with: edged while off, filled once on. */
function CompareBar(props: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <div className={styles.compareBar}>
      <ToggleButton className={styles.compareToggle} pressed={props.on} onClick={props.onToggle}>
        {props.label}
      </ToggleButton>
    </div>
  );
}

/** What the line over the view says: the angle's prompt, or why the last tap kept nothing; none once the set is taken. */
function promptOf(missed: "missed" | "blank" | null, angle: Angle | undefined): string | null {
  if (missed !== null) return copy[missed];
  return angle === undefined ? null : copy.guides[angle];
}

/**
 * The camera's head: the way back to the visit's plan, as from every step, the step's name with the angles taken, and
 * the torch.
 */
function CameraHead(props: {
  id: string;
  title: string;
  /** The shot being taken; none once all five are. */
  angle: Angle | undefined;
  taken: number;
  stream: MediaStream | null;
  heading: (element: HTMLHeadingElement | null) => void;
}) {
  return (
    <header className={styles.top}>
      <IconButton
        className={styles.back}
        data-leaves=""
        d={ICONS.cross}
        label={copy.close}
        onClick={() => {
          leaveFor(`/jobs/${props.id}/plan`);
        }}
      />
      <div className={styles.titles}>
        <h1 className={typeLook("section", styles.title)} ref={props.heading} tabIndex={-1}>
          {props.title}
        </h1>
        <p className={typeLook("secondary", styles.count)}>
          {props.angle === undefined
            ? copy.of(props.taken)
            : copy.taking(props.taken + 1, copy.angles[props.angle].toLowerCase())}
        </p>
      </div>
      <Torch stream={props.stream} />
    </header>
  );
}

/** Retake the last on the phone, and the shutter, or Done once every angle is taken. */
function Controls(props: {
  all: boolean;
  canRetake: boolean;
  canTake: boolean;
  /** The last tap is still being kept on the phone. */
  busy: boolean;
  onRetake: () => void;
  onTake: () => void;
  onDone: () => void;
}) {
  return (
    <div className={styles.controls}>
      <Button
        variant="secondary"
        size="action"
        className={styles.retake}
        disabled={!props.canRetake || props.busy}
        onClick={props.onRetake}
      >
        {copy.retake}
      </Button>
      {props.all ? (
        <Button variant="primary" size="action" busy={props.busy} onClick={props.onDone}>
          {copy.finish}
        </Button>
      ) : (
        <Shutter label={copy.take} disabled={!props.canTake} saving={props.busy} onTake={props.onTake} />
      )}
    </div>
  );
}

/**
 * The camera's stream on the video element. The camera and the element arrive in either order, so the stream is
 * attached whichever is last; capture then waits for the first frame, since a canvas drawn from a video with no
 * dimensions yet holds nothing.
 */
function useView(stream: MediaStream | null) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const attach = useCallback(
    (element: HTMLVideoElement | null) => {
      video.current = element;
      setReady(false);
      if (element !== null && stream !== null) element.srcObject = stream;
    },
    [stream],
  );
  return { video, attach, ready, setReady };
}

/** The visit's card on its way, on the camera's dark. */
const Opening = () => (
  <div className={styles.screen} data-chrome="camera">
    <Loading />
  </div>
);

export function CaptureScreen({ id, phase }: { id: string; phase: Phase }) {
  const title = phase === "before" ? copy.before : copy.after;
  const heading = useScreen(title);
  const { loaded, retry, refused, sentBack, finish } = useStep(id, `${phase}_photos`);
  const [camera, reopen] = useCamera(openCamera);
  const stream = camera.state === "open" ? camera.stream : null;
  const { video, attach, ready, setReady } = useView(stream);
  const { taken, setTaken, refusedAngles } = useTaken(id, phase);
  // Why the last tap kept no frame: it did not save, or it came out blank.
  const [missed, setMissed] = useState<"missed" | "blank" | null>(null);
  const [comparing, setComparing] = useState(false);
  const [comparable, setComparable] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const pictures = useThumbnails(taken);

  const angle: Angle | undefined = ANGLES.find((each) => !taken.some((one) => one.angle === each));
  const compareUrl = angle === undefined ? null : `/api/tech/jobs/${id}/compare/${phase}/${angle}`;

  const take = () =>
    once(async () => {
      if (video.current === null || angle === undefined) return;
      try {
        const frame = await captureFrame(video.current);
        const frameId = await keepFrame({ jobId: id, angle, phase, frame: frame.photo.blob, small: frame.small.blob });
        buzz();
        setMissed(null);
        setTaken((already) => [...already.filter((one) => one.angle !== angle), { angle, frameId, sending: false }]);
      } catch (error) {
        setMissed(error instanceof BlankFrame ? "blank" : "missed");
      }
    });

  const send = (set: Parameters<typeof finish>[0]) => once(() => finish(set));

  // Only a frame on the phone can be taken again: a photograph that reached us stays.
  const last = taken.at(-1);
  const lastOnPhone = last === undefined || last.sending ? null : last.frameId;
  const retake = (frameId: string | null) =>
    once(async () => {
      if (frameId === null) return;
      await removeFrame(frameId);
      setTaken((already) => already.filter((one) => one.frameId !== frameId));
    });

  if (loaded.state === "loading") return <Opening />;
  if (loaded.state === "failed") return <JobFailed failed={loaded} onRetry={retry} />;

  // A refused set says which angles to take again; one ops sent back, what they said (ADR 0246).
  const notice = refused === null ? sentBackNotice(sentBack) : refusalNotice(refusedAngles, taken);
  const canCompare = comparable !== null && comparable === compareUrl;
  const refusedCamera = camera.state === "refused";
  return (
    <main className={styles.screen} data-chrome="camera">
      <CameraHead id={id} title={title} angle={angle} taken={taken.length} stream={stream} heading={heading} />
      {canCompare && (
        <CompareBar
          label={compareLabel(phase, loaded.value.last_visit)}
          on={comparing}
          onToggle={() => {
            setComparing(!comparing);
          }}
        />
      )}
      <FullBar />
      {notice !== null && (
        <p className={typeLook("secondary", styles.alertBar)} role="alert">
          {notice}
        </p>
      )}
      <div className={classes(styles.stage, refusedCamera && styles.stageOff)}>
        {refusedCamera ? (
          <NoCamera busy={busy} onRetry={reopen} onWithout={() => void send({ phase, unavailable: true })} />
        ) : (
          <LiveView
            attach={attach}
            onReady={() => {
              setReady(true);
            }}
            compare={{ id, phase, angle, on: comparing && canCompare, last: loaded.value.last_visit }}
            onCompareLoad={setComparable}
            prompt={promptOf(missed, angle)}
            missed={missed !== null}
          />
        )}
      </div>
      {/* No camera and nothing taken: no strip or shutter, as drawn; once a photo is taken they stay, with Done. */}
      {!(refusedCamera && taken.length === 0) && (
        <div className={styles.dock} data-page-foot="">
          <Tiles taken={taken} now={angle} pictures={pictures} onRetake={(frameId) => void retake(frameId)} />
          <Controls
            all={angle === undefined}
            canRetake={lastOnPhone !== null}
            canTake={stream !== null && ready}
            busy={busy}
            onRetake={() => void retake(lastOnPhone)}
            onTake={() => void take()}
            onDone={() => void send({ phase })}
          />
        </div>
      )}
    </main>
  );
}
