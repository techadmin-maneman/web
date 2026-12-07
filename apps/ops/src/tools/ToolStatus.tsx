// Where a tool stands, wherever it shows: in words, in a badge where something is to be done about it.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { tools as copy } from "../content/tools.ts";
import type { Tool } from "./tools-api.ts";

type Status = Tool["status"];

const TONES: Partial<Readonly<Record<Status, BadgeTone>>> = {
  in_repair: "warning",
  on_its_way: "attention",
  not_received: "error",
  missing: "error",
  lost: "error",
};

export const statusWords = (status: Status): string => copy.statuses[status];

export function ToolStatus({ status }: { readonly status: Status }) {
  const tone = TONES[status];
  return tone === undefined ? <>{statusWords(status)}</> : <Badge tone={tone}>{statusWords(status)}</Badge>;
}
