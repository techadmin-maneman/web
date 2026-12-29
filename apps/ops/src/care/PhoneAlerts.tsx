// Care team's words on the message alerts (docs/decisions/0388-every-message-in-the-chat.md): each member's devices
// that ring, and that the browser in hand blocks them.

import { Badge } from "@maneman/ui/Badge";
import { Note } from "@maneman/ui/Note";
import { care } from "../content/care.ts";
import { shell } from "../content/shell.ts";
import { useMessageAlerts } from "../lib/message-alerts.tsx";
import type { CareMember } from "./care-api.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = care.team.alerts;

/** How many of their devices ring for a message waiting on us; none is red for someone whose turn can come. */
export function AlertsOf({ member }: { readonly member: CareMember }) {
  if (member.alert_devices > 0) return copy.devices(member.alert_devices);
  return member.on_team ? <Badge tone={STATE_TONES.chat.alerts_off}>{copy.off}</Badge> : copy.off;
}

/**
 * Said to someone whose phones ring for as long as the browser blocks them. As they are turned down the banner over the
 * page says it (../frame/MessageBanner.tsx), so this does not.
 */
export function PhoneAlerts() {
  const { device } = useMessageAlerts();
  if (device?.state !== "blocked" || device.asked) return null;
  return <Note>{shell.messages.alerts.blocked}</Note>;
}
