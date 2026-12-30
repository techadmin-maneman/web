// A page opened by its address that the person's access does not reach. One not on the Staff list is told so over
// every page already, so the page says nothing more to them.

import { EmptyState } from "@maneman/ui/EmptyState";
import { shell } from "../content.ts";
import { useNotListed } from "./Shell.tsx";

export function ClosedScreen() {
  const notListed = useNotListed();
  return notListed ? null : <EmptyState look="page" lines={[shell.closed]} />;
}
