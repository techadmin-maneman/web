// What the last page did, said once on the one it led to (./just-made.ts).

import { Toast } from "@maneman/ui/Toast";
import { useEffect, useState } from "react";
import { saidAt, wasSaid } from "./just-made.ts";

export function JustMade({ path }: { path: string }) {
  const [words] = useState(() => saidAt(path));
  useEffect(wasSaid, []);
  return words === null ? null : <Toast>{words}</Toast>;
}
