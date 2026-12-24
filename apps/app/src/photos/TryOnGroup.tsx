// A try-on the client made on the site: the photograph they uploaded beside
// the look made from it (ADR 0082). It takes Photos'
// group, the date over the images, with two where a visit has five, and says
// beneath how long each is kept. An image already deleted stays a blank block,
// as an angle not taken does. A client's kept try-on shows its photograph on
// every visit, and its look until the first fit is photographed (ADR 0084).

import { classes } from "@maneman/ui/classes";
import { fullDate, indiaClock, longDate } from "@maneman/web-kit/dates";
import type { TryOn } from "../api.ts";
import { photos } from "../content.ts";
import { PhotoCell, type OpenPhoto } from "./PhotoRow.tsx";
import type { Relink } from "./relink.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./photos.module.css";
import styles from "./try-on-group.module.css";

const IMAGES = ["photo", "look"] as const;

/**
 * How long each image still held is kept: the photograph for the hour, so its time, or with the look where the site
 * sent its small copy; the look for days.
 */
function heldLine({ photo, look }: TryOn): string {
  const { tryOn } = photos;
  const photoUntil = photo?.kept_until ?? null;
  const lookUntil = look?.kept_until ?? null;
  if (photoUntil !== null && lookUntil !== null) {
    if (photoUntil === lookUntil) return tryOn.keptTogether(longDate(lookUntil));
    return tryOn.keptBoth(indiaClock(photoUntil), longDate(lookUntil));
  }
  if (lookUntil !== null) return tryOn.keptLook(longDate(lookUntil));
  if (photoUntil !== null) return tryOn.keptPhoto(indiaClock(photoUntil));
  return "";
}

/** A client's kept try-on: the photograph until they ask, the look until the first fit is photographed or its day. */
function keptLine({ photo, look }: TryOn): string {
  const { tryOn } = photos;
  const lines: string[] = [];
  if (photo !== null) lines.push(tryOn.photoKept);
  if (look === null) return lines.join(" ");
  lines.push(look.kept_until === null ? tryOn.lookKeptToFirstFit : tryOn.lookKeptUntil(longDate(look.kept_until)));
  return lines.join(" ");
}

export function TryOnGroup(props: { tryOn: TryOn; onOpen: (photo: OpenPhoto) => void; relink: Relink }) {
  const { tryOn } = props;
  const date = fullDate(tryOn.made_on);
  const heading = `try-on-${tryOn.id}`;
  return (
    <section aria-labelledby={heading}>
      <div className={shared.group}>
        <h2 className={typeLook("card", shared.groupDate)} id={heading}>
          {date}
        </h2>
        <p className={typeLook("secondary", shared.groupWhat)}>{photos.tryOn.title}</p>
      </div>
      <div className={classes(shared.row, styles.pair)}>
        {IMAGES.map((image) => {
          const link = tryOn[image];
          if (link === null) return <div key={image} className={shared.cell} />;
          const name = photos.tryOn.images[image];
          const opened: OpenPhoto = {
            link,
            alt: photos.tryOn.alt(name, date),
            title: photos.photoOf(name, date),
            // The file's own type gives the extension (src/routes/client/photos.ts).
            fileName: `mane-man-${tryOn.made_on}-try-on-${image}`,
          };
          return <PhotoCell key={image} thumbnail={link} opened={opened} onOpen={props.onOpen} relink={props.relink} />;
        })}
      </div>
      <p className={typeLook("secondary", styles.kept)}>{tryOn.kept ? keptLine(tryOn) : heldLine(tryOn)}</p>
    </section>
  );
}
