// A photograph in a chat (docs/decisions/0410-photos-in-the-chat.md): in its message, fetched as it comes into
// view, since its viewing is logged as a client photograph's is, and opened whole at a press; and the one picked for a
// reply, made small in the browser, over the reply's words until it goes.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Note } from "@maneman/ui/Note";
import { TextButton } from "@maneman/ui/TextLink";
import { useNearView } from "@maneman/ui/useNearView";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { openDocument } from "@maneman/web-kit/documents";
import { smallJpeg } from "@maneman/web-kit/small-jpeg";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { care as copy } from "../content/care.ts";
import { careApi, chatPhotoPath, type ThreadItem } from "./care-api.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./thread.module.css";

type Photo = NonNullable<Extract<ThreadItem, { kind: "in" | "out" | "note" }>["photo"]>;

/** The narrowest and the widest a photograph is drawn, width to height: past either, its edges are cut. */
const NARROWEST = 0.6;
const WIDEST = 2;

/** Its shape, from its own size, so the chat stands still as it comes; a square where its file does not say. */
const shapeOf = ({ width, height }: Photo): number =>
  width === null || height === null ? 1 : Math.min(WIDEST, Math.max(NARROWEST, width / height));

/** The photograph's file, fetched once it comes into view, and again on asking where it did not load. */
function useFile(chat: string, photo: Photo) {
  const [room, near] = useNearView<HTMLSpanElement>();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const fetched = useRef(false);
  const load = () =>
    once(async () => {
      const answer = await careApi.chatPhoto(chat, photo.id);
      setFailed(!answer.ok);
      if (answer.ok) setUrl(URL.createObjectURL(answer.body));
    });
  useEffect(() => {
    if (!near || fetched.current) return;
    fetched.current = true;
    void load();
  });
  useEffect(
    () => () => {
      if (url !== null) URL.revokeObjectURL(url);
    },
    [url],
  );
  return { room, url, failed, busy, load };
}

export function ChatPhoto({ chat, photo }: { readonly chat: string; readonly photo: Photo }) {
  const { room, url, failed, busy, load } = useFile(chat, photo);
  const [unopened, setUnopened] = useState(false);
  const [opening, once] = useOneAtATime();
  const picture = useRef<HTMLButtonElement>(null);
  // Before it is first drawn, as the page's policy takes no style written in the markup.
  const shape = shapeOf(photo);
  useLayoutEffect(() => {
    room.current?.style.setProperty("--shape", String(shape));
  }, [room, shape]);
  /** Whether someone pressed Show the photo: the keyboard is then on a button that goes as the photo comes. */
  const asked = useRef(false);
  // Show the photo goes as the photo comes: the keyboard goes on from the photo.
  useEffect(() => {
    if (url !== null && asked.current && document.activeElement === document.body)
      picture.current?.focus({ preventScroll: true });
  }, [url]);
  const open = () =>
    once(async () => {
      setUnopened((await openDocument(chatPhotoPath(chat, photo.id))) !== "opened");
    });
  return (
    <>
      <span ref={room} className={styles.photo}>
        {url !== null && (
          <TextButton
            ref={picture}
            inline
            className={styles.whole}
            aria-label={copy.thread.openPhoto}
            busy={opening}
            onClick={() => void open()}
          >
            <img src={url} alt="" />
          </TextButton>
        )}
        {url === null && failed && (
          <span className={typeLook("secondary", styles.unshown)}>
            <span role="status">{busy ? copy.loadingMore : copy.thread.photoFailed}</span>
            <Button
              icon={ACTION_ICONS.refreshCw}
              variant="secondary"
              size="small"
              busy={busy}
              onClick={() => {
                asked.current = true;
                void load();
              }}
            >
              {copy.thread.showPhoto}
            </Button>
          </span>
        )}
      </span>
      {unopened && (
        <span className={typeLook("secondary", styles.failed)} role="alert">
          {copy.thread.photoUnopened}
        </span>
      )}
    </>
  );
}

/** A photograph re-encoded small, its place, device and time left out of it, as every one the console sends goes. */
export async function smallPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    return (await smallJpeg(bitmap, bitmap.width, bitmap.height)).blob;
  } finally {
    bitmap.close();
  }
}

/** The photograph picked for a reply, with the way to take it out; null while it is made small, its place kept. */
export function PickedPhoto(props: {
  readonly photo: Blob | null;
  readonly disabled: boolean;
  readonly onRemove: () => void;
}) {
  const { photo } = props;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (photo === null) return undefined;
    const made = URL.createObjectURL(photo);
    setUrl(made);
    return () => {
      URL.revokeObjectURL(made);
    };
  }, [photo]);
  return (
    <div className={styles.picked}>
      <span className={styles.pickedRoom}>{photo !== null && url !== null && <img src={url} alt="" />}</span>
      {photo === null && <Note role="status">{copy.compose.photoComing}</Note>}
      {photo !== null && (
        <Button
          icon={ACTION_ICONS.x}
          variant="secondary"
          size="small"
          disabled={props.disabled}
          onClick={props.onRemove}
        >
          {copy.compose.removePhoto}
        </Button>
      )}
    </div>
  );
}
