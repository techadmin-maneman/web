// A photograph in a chat (docs/decisions/0410-photos-in-the-chat.md): in its message, fetched as it comes near the
// screen, since its viewing is logged as a client photograph's is, and opened whole at a press; and the one picked for a
// reply, made small in the browser, over the reply's words until it goes.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { TextButton } from "@maneman/ui/TextLink";
import { useNearView } from "@maneman/ui/useNearView";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { openDocument } from "@maneman/web-kit/documents";
import { smallJpeg } from "@maneman/web-kit/small-jpeg";
import { useCallback, useEffect, useState } from "react";
import { care as copy } from "../content/care.ts";
import { careApi, chatPhotoPath, type ThreadItem } from "./care-api.ts";
import styles from "./thread.module.css";

type Photo = NonNullable<Extract<ThreadItem, { kind: "in" | "out" | "note" }>["photo"]>;

/** The narrowest and the widest a photograph is drawn, width to height: past either, its edges are cut. */
const NARROWEST = 0.6;
const WIDEST = 2;

/** Its shape, from its own size, so the chat stands still as it comes; a square where its file does not say. */
const shapeOf = ({ width, height }: Photo): number =>
  width === null || height === null ? 1 : Math.min(WIDEST, Math.max(NARROWEST, width / height));

export function ChatPhoto({ chat, photo }: { readonly chat: string; readonly photo: Photo }) {
  const [room, near] = useNearView<HTMLSpanElement>();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const fetched = useCallback(async () => {
    setFailed(false);
    const answer = await careApi.chatPhoto(chat, photo.id);
    if (answer.ok) setUrl(URL.createObjectURL(answer.body));
    else setFailed(true);
  }, [chat, photo.id]);
  useEffect(() => {
    if (near) void fetched();
  }, [near, fetched]);
  useEffect(
    () => () => {
      if (url !== null) URL.revokeObjectURL(url);
    },
    [url],
  );
  const open = () =>
    once(async () => {
      if ((await openDocument(chatPhotoPath(chat, photo.id))) !== "opened") setFailed(true);
    });
  return (
    <span ref={room} className={styles.photo} style={{ aspectRatio: String(shapeOf(photo)) }}>
      {failed ? (
        <Button icon={ACTION_ICONS.eye} variant="outline" size="small" onClick={() => void fetched()}>
          {copy.thread.showPhoto}
        </Button>
      ) : (
        url !== null && (
          <TextButton
            inline
            className={styles.whole}
            aria-label={copy.thread.openPhoto}
            busy={busy}
            onClick={() => void open()}
          >
            <img src={url} alt="" />
          </TextButton>
        )
      )}
    </span>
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

/** The photograph picked for a reply, with the way to take it out. */
export function PickedPhoto(props: {
  readonly photo: Blob;
  readonly disabled: boolean;
  readonly onRemove: () => void;
}) {
  const { photo } = props;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(photo);
    setUrl(made);
    return () => {
      URL.revokeObjectURL(made);
    };
  }, [photo]);
  return (
    <div className={styles.picked}>
      {url !== null && <img src={url} alt="" />}
      <Button icon={ACTION_ICONS.x} variant="outline" size="small" disabled={props.disabled} onClick={props.onRemove}>
        {copy.compose.removePhoto}
      </Button>
    </div>
  );
}
