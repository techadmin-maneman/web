import "../refs-as-props.ts";
import { FileInput } from "@maneman/ui/Field";
import { CLIENT_ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { ConsentLine } from "@maneman/ui/ConsentLine";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import { CLIENT_WORDS } from "@maneman/web-kit/client-words";
import { PhotoCapture, type Take } from "@maneman/ui/PhotoCapture";
import { lightOf } from "@maneman/web-kit/small-jpeg";
import { useEffect, useRef, useState } from "preact/hooks";
import { notices, tryOn, tryOnTeaser } from "../../content/site.ts";
import type { IslandPicture } from "../../lib/island-picture.ts";
import BeforeAfter from "../BeforeAfter.tsx";
import { useReleased } from "./hooks.ts";
import { LegalLinks } from "../LegalLinks.tsx";
import { Title, type HeadingRef } from "./Title.tsx";
import styles from "./upload.module.css";

/** Whether the device has a camera, as far as it says, so that Take a photo is offered; null until it has said. */
function useHasCamera(): boolean | null {
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => {
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    if (devices?.enumerateDevices === undefined) {
      setHas(true);
      return;
    }
    devices
      .enumerateDevices()
      .then((found) => {
        setHas(found.some((device) => device.kind === "videoinput"));
      })
      .catch(() => {
        setHas(true);
      });
  }, []);
  return has;
}

/** Below this average light, out of 255, a photo is too dark to make a good look from. */
const DARKEST = 64;
/** Below this spread of light the picture is all one shade: the lens covered, or a camera that gave black. */
const LEAST_SPREAD = 6;

/** What to say over a photo before it is used: blank, too dark, or nothing. */
async function noteFor(photo: Blob): Promise<string | null> {
  try {
    const picture = await createImageBitmap(photo);
    const light = lightOf(picture, picture.width, picture.height);
    picture.close();
    if (light.spread < LEAST_SPREAD) return tryOn.upload.capture.blank;
    return light.mean < DARKEST ? tryOn.upload.capture.dark : null;
  } catch {
    return null;
  }
}

/** The one photo there is to take: the face, held in the outline. */
const FACE: readonly Take[] = [
  { key: "face", label: tryOn.upload.capture.title, prompt: tryOn.upload.capture.hint, guide: "head" },
];

/** What using the photo agrees to: the photo notice's one line. */
function PhotoAgreement() {
  const { line } = notices.photo;
  if (line === undefined) return null;
  return <ConsentLine line={line} href={line.href} more={CLIENT_WORDS.noticeMore} tone="onNavy" />;
}

/** Where the photo being looked at came from: this page's camera, the phone's own, or the files. */
type From = "camera" | "phone" | "files";

interface Looking {
  readonly from: From;
  readonly file: File;
  readonly url: string;
  readonly note: string | null;
}

/** The file an input was given, the input cleared so that choosing the same file again is still a choice. */
function takeFile(event: Event): File | undefined {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  return file;
}

/** The camera open with nothing taken yet, a photo being looked at, or neither; and a photo to look at. */
function useTaking() {
  const [taking, setTaking] = useState<"camera" | Looking | null>(null);
  const looking = taking !== null && taking !== "camera" ? taking : null;
  useReleased(looking?.url ?? null);

  function look(from: From, file: File) {
    const url = URL.createObjectURL(file);
    setTaking({ from, file, url, note: null });
    void noteFor(file).then((note) => {
      setTaking((now) => (now !== null && now !== "camera" && now.url === url ? { ...now, note } : now));
    });
  }

  return { taking, looking, setTaking, look };
}

interface TeaserProps {
  readonly heading: HeadingRef;
  readonly before: IslandPicture;
  readonly after: IslandPicture;
}

/** One of the pair: the one fetched `first` is the page's largest paint, and the other waits behind it. */
function Photo({ picture, first = false }: { picture: IslandPicture; first?: boolean }) {
  return (
    <picture>
      <source type="image/avif" srcset={picture.avif} sizes={picture.sizes} />
      <img
        src={picture.src}
        srcset={picture.webp}
        sizes={picture.sizes}
        alt={picture.alt}
        class={styles.photo}
        decoding="sync"
        fetchpriority={first ? "high" : "low"}
      />
    </picture>
  );
}

/** What the try-on is, and the home page's before and after. */
function Teaser(props: TeaserProps) {
  return (
    <>
      <div class={styles.words}>
        <p class={typeLook("secondary", classes(strong, "eyebrow"))}>{tryOnTeaser.eyebrow}</p>
        <Title heading={props.heading} className={typeLook("section", classes("section-title", styles.title))}>
          {tryOn.upload.title}
        </Title>
        <p class="lead">{tryOnTeaser.body}</p>
      </div>
      <BeforeAfter
        className={styles.pair}
        start={tryOnTeaser.start_percent}
        beforeLabel={tryOnTeaser.before}
        afterLabel={tryOnTeaser.after}
        sliderLabel={tryOnTeaser.sliderLabel}
        sliderValue={tryOnTeaser.sliderValue}
        before={<Photo picture={props.before} />}
        after={<Photo picture={props.after} first />}
      />
    </>
  );
}

/**
 * A button pressed before the try-on woke, which the page drew busy (site/src/pages/try.astro), is pressed now: once
 * the buttons are `ready`, the device having said whether Take a photo is one of them.
 */
function useEarlyPress(within: { readonly current: HTMLElement | null }, ready: boolean): void {
  useEffect(() => {
    if (!ready) return;
    const pressed = within.current?.querySelector<HTMLButtonElement>("button[aria-busy]");
    pressed?.removeAttribute("aria-busy");
    pressed?.click();
  }, [within, ready]);
}

/** The blocked camera's message, read out as it shows, and with Take a photo. */
const BLOCKED_ID = "try-camera-blocked";

/** The ways to a photograph, and what becomes of it. */
function Ways(props: { hasCamera: boolean | null; blocked: boolean; onCamera: () => void; onFiles: () => void }) {
  const ways = useRef<HTMLDivElement>(null);
  useEarlyPress(ways, props.hasCamera !== null);
  const offersCamera = props.hasCamera !== false;
  return (
    <div ref={ways} class={styles.ways}>
      <div role="status">
        {props.blocked && (
          <InlineMessage tone="note" id={BLOCKED_ID} className={styles.blocked}>
            {tryOn.upload.blocked}
          </InlineMessage>
        )}
      </div>
      <div class={styles.actions}>
        {offersCamera && (
          <Button
            variant="primary"
            size="action"
            icon={CLIENT_ICONS.camera}
            iconSize="sm"
            aria-describedby={props.blocked ? BLOCKED_ID : undefined}
            onClick={props.onCamera}
          >
            {tryOn.upload.camera}
          </Button>
        )}
        <Button variant={offersCamera ? "secondary" : "primary"} size="action" onClick={props.onFiles}>
          {tryOn.upload.choose}
        </Button>
      </div>
      <p class={typeLook("caption", styles.trust)}>{tryOn.upload.trust}</p>
      <LegalLinks alone={styles.legal} />
    </div>
  );
}

/**
 * Step one, on one screen: what the try-on is, the home page's before and after, then a photograph taken or chosen,
 * looked at before it is used. The camera opens over the page, the whole screen on a phone; where the browser will not
 * open it, Take a photo asks for the phone's own camera through a file input instead, which a phone answers with its
 * camera app.
 */
export function Upload(props: TeaserProps & { onChoose: (file: File) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const phoneCamera = useRef<HTMLInputElement>(null);
  const hasCamera = useHasCamera();
  const [blocked, setBlocked] = useState(false);
  const { taking, looking, setTaking, look } = useTaking();

  function again() {
    if (looking?.from === "files") fileInput.current?.click();
    else if (looking?.from === "phone") phoneCamera.current?.click();
    else setTaking("camera");
  }

  const chosen = (from: From) => (event: Event) => {
    const file = takeFile(event);
    if (file !== undefined) look(from, file);
  };

  const capture = tryOn.upload.capture;
  return (
    <div class={styles.screen} data-first-screen>
      <Teaser heading={props.heading} before={props.before} after={props.after} />
      <Ways
        hasCamera={hasCamera}
        blocked={blocked}
        onCamera={() => {
          if (blocked) phoneCamera.current?.click();
          else setTaking("camera");
        }}
        onFiles={() => {
          fileInput.current?.click();
        }}
      />
      <FileInput ref={fileInput} accept="image/jpeg,image/png" hidden onChange={chosen("files")} />
      <FileInput ref={phoneCamera} accept="image/*" capture="user" hidden onChange={chosen("phone")} />
      {taking !== null && (
        <PhotoCapture
          takes={FACE}
          looking={
            looking && {
              src: looking.url,
              alt: capture.still,
              check: capture.check,
              note: looking.note,
              agreement: <PhotoAgreement />,
              use: capture.use,
              onUse: () => {
                setTaking(null);
                props.onChoose(looking.file);
              },
            }
          }
          words={{ ...capture, again: looking?.from === "files" ? capture.another : capture.retake }}
          onTaken={(photo) => {
            look("camera", new File([photo], "camera.jpg", { type: "image/jpeg" }));
          }}
          onRefused={() => {
            setTaking(null);
            setBlocked(true);
          }}
          onAgain={again}
          onClose={() => {
            setTaking(null);
          }}
        />
      )}
    </div>
  );
}
