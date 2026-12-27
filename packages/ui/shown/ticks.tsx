// The library page's ticks, with the files, photos, addresses and labels a form takes in (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Icon } from "../Icon.tsx";
import { PhotoPick } from "../PhotoPick.tsx";
import { ScanField } from "../ScanField.tsx";
import { addresses } from "./addresses.tsx";
import { choices } from "./choices.tsx";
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
  ...choices,
  ...addresses,
  ...shown("ScanField", [...focused(() => <ScanField words={FIELDS.scan} onScan={nothing} />)]),
];
