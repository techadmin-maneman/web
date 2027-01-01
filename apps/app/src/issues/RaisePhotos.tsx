// The raise screen's photographs (./RaiseScreen.tsx), shown as they will be sent, each with a way to take it out.

import { ICONS } from "@maneman/brand/icons";
import { Card } from "@maneman/ui/Card";
import { Icon } from "@maneman/ui/Icon";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { PhotoPick } from "@maneman/ui/PhotoPick";
import { PhotoTray } from "@maneman/ui/PhotoTray";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import { PROBLEM_PHOTOS_MAX } from "@rules/policy/problems.ts";
import { issues } from "../content.ts";
import type { useReportPhotos } from "./useReportPhotos.ts";
import styles from "./raise.module.css";

export function RaisePhotos({ photos }: { photos: ReturnType<typeof useReportPhotos> }) {
  const copy = issues.raise;
  return (
    <Card as="section" labelledBy="photos">
      <h2 className={typeLook("secondary", classes(strong, styles.title))} id="photos">
        {copy.photos} <span className={styles.hint}>{copy.photosHint}</span>
      </h2>
      <PhotoTray photos={photos.picked} labelledBy="photos" removeLabel={copy.removePhoto} onRemove={photos.remove}>
        {photos.picked.length < PROBLEM_PHOTOS_MAX && (
          <PhotoPick look="tile" label={copy.addPhotos} multiple onPick={photos.pick}>
            <Icon d={ICONS.plus} size="md" />
          </PhotoPick>
        )}
      </PhotoTray>
      {photos.isUnread && <InlineMessage tone="error">{copy.photoUnread}</InlineMessage>}
      {photos.isOver && <InlineMessage tone="error">{issues.page.photosFull}</InlineMessage>}
    </Card>
  );
}
