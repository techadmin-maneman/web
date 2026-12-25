// The way to ops from anywhere the app tells the technician to ask them: a call to ops' phone, or a WhatsApp to it, which
// arrives in the console's Care inbox. Each carries its icon: the call the prototype's, the WhatsApp WhatsApp's
// own mark. Where ops are the screen's one ask, under a title that names them, as Me's Contact sheet, the call is
// filled and each says its way alone.

import { BRAND_MARKS, GLYPHS } from "@maneman/brand/icons";
import { ButtonLink } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { OPS_NUMBER, whatsappChat } from "@maneman/web-kit/whatsapp";
import { ops as copy } from "../content.ts";
import { classes } from "@maneman/ui/classes";
import styles from "./reach-ops.module.css";

export function ReachOps({
  className,
  named = false,
}: {
  readonly className?: string;
  /** Under a title that names ops: the call filled, and "Call" and "WhatsApp" alone. */
  readonly named?: boolean;
}) {
  return (
    <div className={classes(styles.reach, className)}>
      <ButtonLink variant={named ? "primary" : "secondary"} size="action" href={`tel:+${OPS_NUMBER}`}>
        <Icon d={GLYPHS.phone} size="sm" />
        <span>{named ? copy.callShort : copy.call}</span>
      </ButtonLink>
      <ButtonLink
        variant="secondary"
        size="action"
        href={whatsappChat(OPS_NUMBER)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Icon d={BRAND_MARKS.whatsapp} size="sm" />
        <span>{named ? copy.whatsAppShort : copy.whatsApp}</span>
      </ButtonLink>
    </div>
  );
}
