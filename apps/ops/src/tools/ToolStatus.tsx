// Where a tool stands, wherever it shows: in words, in a badge where something is to be done about it.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { tools as copy } from "../content/tools.ts";
import type { Tool } from "./tools-api.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

type Status = Tool["status"];

const TONES: Partial<Readonly<Record<Status, BadgeTone>>> = {
  in_repair: STATE_TONES.tool.in_repair,
  on_its_way: STATE_TONES.tool.on_its_way,
  not_received: STATE_TONES.tool.not_received,
  missing: STATE_TONES.tool.missing,
  lost: STATE_TONES.tool.lost,
};

export const statusWords = (status: Status): string => copy.statuses[status];

export function ToolStatus({ status }: { readonly status: Status }) {
  const tone = TONES[status];
  return tone === undefined ? <>{statusWords(status)}</> : <Badge tone={tone}>{statusWords(status)}</Badge>;
}
