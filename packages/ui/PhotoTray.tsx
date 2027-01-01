// Photographs picked and not sent yet: each a small tile as it will be sent, with a cross to take it out, and the way to
// pick more after them while there is room. One the phone is still reading has its tile from the first.
//
//   <PhotoTray photos={picked} labelledBy="photos" removeLabel={copy.removePhoto} onRemove={remove}>
//     {picked.length < 3 && <PhotoPick look="tile" …/>}
//   </PhotoTray>

import { ICONS } from "@maneman/brand/icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton } from "./IconButton.tsx";
import { Spinner } from "./Spinner.tsx";
import styles from "./photo-tray.module.css";

/** A photograph held by the page, at an address of its own, given back as it goes. */
function Held({ photo }: { photo: Blob }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(photo);
    setUrl(made);
    return () => {
      URL.revokeObjectURL(made);
    };
  }, [photo]);
  return url === undefined ? null : <img src={url} alt="" />;
}

export function PhotoTray({
  photos,
  labelledBy,
  removeLabel,
  onRemove,
  children,
}: {
  /** In the order picked; `photo` is null while it is read. */
  readonly photos: readonly { readonly id: number; readonly photo: Blob | null }[];
  /** The heading over them. */
  readonly labelledBy: string;
  /** "Remove photo 1". */
  readonly removeLabel: (n: number) => string;
  readonly onRemove: (id: number) => void;
  /** The way to pick more: a PhotoPick drawn as a tile, or nothing once it is full. */
  readonly children: ReactNode;
}) {
  const tray = useRef<HTMLDivElement>(null);
  return (
    <div ref={tray} role="group" tabIndex={-1} aria-labelledby={labelledBy} className={styles.tray}>
      {photos.map(({ id, photo }, index) => (
        <div key={id} className={styles.photo} aria-busy={photo === null}>
          {photo === null ? <Spinner size="sm" /> : <Held photo={photo} />}
          <IconButton
            className={styles.remove}
            d={ICONS.cross}
            size="small"
            label={removeLabel(index + 1)}
            onClick={() => {
              onRemove(id);
              // The button pressed goes with its photograph.
              tray.current?.focus();
            }}
          />
        </div>
      ))}
      {children}
    </div>
  );
}
