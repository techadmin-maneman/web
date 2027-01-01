// The board's tray, opened: a job nobody holds yet, read before it is put on a
// technician. The client, the window asked beside the one offered, the visit's
// details, who is free to take it, the block drawer's two ways to the client, and
// Assign, which takes the job up for the list of technicians' days to put it on.

import { ActionBar } from "@maneman/ui/ActionBar";
import { Badge } from "@maneman/ui/Badge";
import { BRAND_MARKS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Suggestions } from "./Suggestions.tsx";
import type { Target } from "./job.ts";
import { Drawer } from "@maneman/ui/Drawer";
import { lengthShort } from "@maneman/web-kit/visit-length";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import type { BoardRow, Unassigned } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { dispatch } from "../content.ts";
import { clientPath } from "../route.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./dispatch.module.css";
import { nameOf } from "./job.ts";
import { askedWord, offeredWord } from "./Tray.tsx";
import { firstNameOf } from "@rules/lib/names.ts";
import { NoValue } from "@maneman/ui/NoValue";
import { STATE_TONES } from "../lib/state-tones.ts";

interface Props {
  readonly each: Unassigned;
  /** Null when the person's access does not let them put a job on a technician. */
  readonly onAssign: (() => void) | null;
  /** Puts it on a technician chosen of those free; null where the person may not. */
  readonly onAssignTo: ((to: Target) => void) | null;
  readonly technicians: readonly BoardRow[];
  readonly onClose: () => void;
}

export function TrayDrawer({ each, onAssign, onAssignTo, technicians, onClose }: Props) {
  const copy = dispatch.drawer;
  const person = each.person;
  const referredBy = person === null ? null : person.referred_by;
  const offered = offeredWord(each.date, each.offered_window);
  const rows = [
    each.type === null
      ? { key: copy.rows.length, value: lengthShort(each.minutes) }
      : { key: copy.rows.type, value: copy.type(dispatch.typeNames[each.type], each.minutes) },
    ...(each.service === null ? [] : [{ key: copy.rows.service, value: each.service }]),
    { key: copy.rows.area, value: each.sector === null ? <NoValue /> : copy.area(each.sector, each.pincode) },
    ...(referredBy === null ? [] : [{ key: copy.rows.referred, value: referredBy }]),
  ];

  return (
    <Drawer
      titleId="tray-drawer-title"
      title={
        person === null ? (
          nameOf({ kind: "unassigned", job: each })
        ) : (
          <OpsLink to={clientPath(person.id, "visits")}>{person.name}</OpsLink>
        )
      }
      sub={
        <>
          {askedWord(each)}
          {offered !== null && ` · ${dispatch.tray.offered(offered)}`}
        </>
      }
      aside={
        <Badge tone={STATE_TONES.pays[each.badge]} className={styles.badge}>
          {copy.badges[each.badge]}
        </Badge>
      }
      onClose={onClose}
      foot={
        <ActionBar
          cancel={
            person !== null &&
            person.number_wrong !== true && (
              <span className={styles.footIcons}>
                <ButtonLink
                  variant="secondary"
                  href={whatsappChat(person.mobile)}
                  target="_blank"
                  rel="noopener noreferrer"
                  icon={BRAND_MARKS.whatsapp}
                >
                  {copy.whatsapp(firstNameOf(person.name))}
                </ButtonLink>
              </span>
            )
          }
        >
          {onAssign !== null && (
            <Button variant="primary" onClick={onAssign}>
              {copy.assign}
            </Button>
          )}
        </ActionBar>
      }
    >
      {onAssignTo !== null && <Suggestions each={each} technicians={technicians} onAssign={onAssignTo} />}
      <DescriptionList items={rows.map((row) => ({ term: row.key, details: row.value }))} />
      {each.was_technician !== null && (
        <p className={typeLook("body", styles.untoldLine)}>{dispatch.tray.was(each.was_technician.name)}</p>
      )}
    </Drawer>
  );
}
