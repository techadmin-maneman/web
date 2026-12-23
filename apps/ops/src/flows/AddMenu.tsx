// Where a flow takes something more: the plus on each line of its canvas, and on a phone the one button under its list.
// Either offers what may be added there, each opening its drawer (./AddDrawer.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Icon } from "@maneman/ui/Icon";
import { Popover, PopoverItem } from "@maneman/ui/Popover";
import { editing as words } from "../content/flow-drawers.ts";
import type { AddKind, Adding } from "./adding.ts";
import type { FlowPage } from "./flow-view.ts";
import { STEP_ICONS } from "./FlowParts.tsx";
import styles from "./add-menu.module.css";

const ICONS_OF = { ...STEP_ICONS, fall: ACTION_ICONS.logOut } as const;

function Menu(props: {
  readonly page: FlowPage;
  readonly label: string;
  readonly className: string | undefined;
  readonly offers: readonly Adding[];
  readonly side?: "above";
}) {
  const { page, label, className, offers, side = "below" } = props;
  const plus = <Icon d={ACTION_ICONS.plus} size="xs" />;
  return (
    <Popover label={label} className={className} align="start" side={side} button={plus}>
      {(close) =>
        offers.map((offer) => (
          <PopoverItem
            key={offer.kind}
            onClick={() => {
              close();
              // A new one each press, so that an end refused is asked again.
              page.add({ ...offer });
            }}
          >
            <span className={styles.kind}>
              <Icon d={ICONS_OF[offer.kind]} size="xs" />
              {words.add.kinds[offer.kind]}
            </span>
          </PopoverItem>
        ))
      }
    </Popover>
  );
}

/** What a place on the canvas takes; nothing is drawn at one that takes nothing. */
export function AddHere({ page, place }: { page: FlowPage; place: string }) {
  const kinds = page.adds.get(place);
  if (kinds === undefined) return null;
  const offers = kinds.map((kind) => ({ kind, place }));
  return (
    <Menu page={page} label={words.add.at(page.places.get(place) ?? "")} className={styles.here} offers={offers} />
  );
}

const KINDS = ["wait", "branch", "fall", "end"] as const satisfies readonly AddKind[];

/** On a phone: each at the last place that takes one, for its drawer to change. */
export function AddStep({ page }: { page: FlowPage }) {
  const places = [...page.adds];
  const offers = KINDS.flatMap((kind): Adding[] => {
    const last = places.findLast(([, kinds]) => kinds.includes(kind));
    if (last === undefined) return [];
    return [{ kind, place: last[0], ...(kind === "end" ? { isOpen: true } : {}) }];
  });
  if (offers.length === 0) return null;
  return (
    <div className={styles.foot}>
      <Menu page={page} label={words.add.step} className={styles.step} offers={offers} side="above" />
    </div>
  );
}
