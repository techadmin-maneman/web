// A person's try-ons, beneath their visits' photographs (docs/decisions/0422-one-profile-one-timeline.md): each the
// photograph they uploaded beside the look made from it, with what was chosen and when; one already deleted says so. With
// both there the pair opens large, under the slider.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CompareLarge, ComparePair, type ComparePicture, type NoPicture } from "@maneman/ui/ComparePair";
import { classes } from "@maneman/ui/classes";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelLoading } from "@maneman/ui/States";
import { fullDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { ClientTryOn } from "../api.ts";
import { clients } from "../content.ts";
import { tryOnChosen, tryOns as copy } from "../content/try-ons.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./try-ons.module.css";

/** One image once its bytes have been asked for: the image, or why it did not come; null where it is deleted. */
type TryOnImage = { readonly url: string | null; readonly code: string | null } | null;

export interface ShownTryOn {
  readonly tryOn: ClientTryOn;
  readonly photo: TryOnImage;
  readonly look: TryOnImage;
}

type Which = "photo" | "look";

function halfOf({ tryOn, ...shown }: ShownTryOn, which: Which): ComparePicture | NoPicture {
  const image = shown[which];
  if (image === null) return { icon: ACTION_ICONS.eyeOff, gone: copy.deleted[which] };
  if (image.url === null)
    return {
      icon: ACTION_ICONS.triangleExclamationPoint,
      gone: errorText(clients.photos.errors, { code: image.code ?? "unknown" }),
    };
  return { src: image.url, name: copy.names[which], alt: copy.alt[which](fullDate(tryOn.made_on)) };
}

interface Large {
  readonly date: string;
  readonly chosen: string | undefined;
  readonly before: ComparePicture;
  readonly after: ComparePicture;
}

/** `shown`: null until their images are here. `beneath`, under their visits' photographs, a rule between the two. */
export function TryOns(props: { readonly shown: readonly ShownTryOn[] | null; readonly beneath: boolean }) {
  const { shown, beneath } = props;
  const [large, setLarge] = useState<Large | null>(null);
  return (
    <section className={classes(styles.tryOns, beneath && styles.beneath)} aria-labelledby="photos-try-ons">
      <h4 className={typeLook("card", styles.title)} id="photos-try-ons">
        {copy.title}
      </h4>
      {shown === null && <PanelLoading />}
      <div className={styles.pairs}>
        {shown?.map((each) => {
          const before = halfOf(each, "photo");
          const after = halfOf(each, "look");
          const date = fullDate(each.tryOn.made_on);
          const chosen = tryOnChosen(each.tryOn.stage, each.tryOn.colour) ?? undefined;
          const open =
            "src" in before && "src" in after
              ? {
                  label: copy.compareOf(date),
                  onOpen: () => {
                    setLarge({ date, chosen, before, after });
                  },
                }
              : undefined;
          return (
            <ComparePair key={each.tryOn.id} before={before} after={after} caption={chosen} aside={date} open={open} />
          );
        })}
      </div>
      {large !== null && (
        <FormDrawer
          title={copy.titleOf(large.date)}
          onClose={() => {
            setLarge(null);
          }}
        >
          <CompareLarge
            before={large.before}
            after={large.after}
            caption={large.chosen}
            label={copy.compare}
            valueText={copy.at}
          />
        </FormDrawer>
      )}
    </section>
  );
}
