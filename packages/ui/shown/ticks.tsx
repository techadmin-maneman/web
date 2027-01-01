// The library page's ticks, with the files, photos, addresses and labels a form takes in (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useId, useState } from "react";
import { Icon } from "../Icon.tsx";
import { PhotoPick } from "../PhotoPick.tsx";
import { PhotoTray } from "../PhotoTray.tsx";
import { ScanField } from "../ScanField.tsx";
import { addresses } from "./addresses.tsx";
import { choices } from "./choices.tsx";
import { facePicked } from "./faces.tsx";
import { files } from "./files.tsx";
import { focused, named, nothing, reached, shown, type Sample } from "./sample.tsx";
import { FIELDS } from "./words.ts";

const photos = (look: "button" | "tile" | "words") => (
  <PhotoPick
    look={look}
    {...(look === "button" ? { icon: ACTION_ICONS.plus } : {})}
    label={FIELDS.photos}
    onPick={nothing}
  >
    {look === "tile" ? <Icon d={ACTION_ICONS.plus} size="md" /> : FIELDS.photos}
  </PhotoPick>
);

/** Each picked photograph read, or still being read. */
function Tray({ picked }: { picked: readonly ("read" | "reading")[] }) {
  const [held] = useState(() => picked.map((each, id) => ({ id, photo: each === "read" ? facePicked() : null })));
  const id = useId();
  return (
    <>
      <span hidden id={id}>
        {FIELDS.photos}
      </span>
      <PhotoTray photos={held} labelledBy={id} removeLabel={FIELDS.removePhoto} onRemove={nothing}>
        {picked.length < 3 && photos("tile")}
      </PhotoTray>
    </>
  );
}

export const ticks: readonly Sample[] = [
  ...files,
  ...shown("PhotoPick", [
    ["As a button", () => photos("button")],
    ["As a tile", () => photos("tile")],
    ["As words", () => photos("words")],
    ...named("As a button", [reached(() => photos("button"))]),
    ...named("As a tile", [reached(() => photos("tile"))]),
    ...named("As words", [reached(() => photos("words"))]),
  ]),
  ...shown("PhotoTray", [
    ["Empty", () => <Tray picked={[]} />],
    ["One being read", () => <Tray picked={["read", "reading"]} />],
    ["Three", () => <Tray picked={["read", "read", "read"]} />],
    // Its first cross: the tray before it takes the focus only as a photograph is taken out.
    ...named("Three", [reached(() => <Tray picked={["read", "read", "read"]} />, 1)]),
  ]),
  ...choices,
  ...addresses,
  ...shown("ScanField", [...focused(() => <ScanField words={FIELDS.scan} onScan={nothing} />)]),
];
