// What a page shows while its code loads, the first time it opens: its own head, and the tab bar on a tab's own page,
// so the frame never drops away and leaves no way back.

import { Loading } from "@maneman/ui/States";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { titles } from "../content.ts";
import { backOf, tabOf, type Route } from "../route.ts";
import { Shell } from "./Shell.tsx";

function headerOf(route: Route) {
  if (route.page === "home") return { kind: "home" } as const;
  if (tabOf(route) !== null) return { kind: "tab", title: titles[route.page] } as const;
  // The profile's own heading is the client's name, so its head has none.
  const title = route.page === "profile" ? undefined : titles[route.page];
  return { kind: "back", ...(title === undefined ? {} : { title }), to: backOf(route) } as const;
}

/** The pages that are one list, drawn as rows from the first, as they are while the list itself comes. */
const LISTS: ReadonlySet<Route["page"]> = new Set(["alerts", "payments", "visits"]);

/** The pages whose first heading is in what is still to come: the greeting, and the client's name. */
const NAMED_BELOW: ReadonlySet<Route["page"]> = new Set(["home", "profile"]);

/** The pages whose blocks are cards on grey. */
const ON_GREY: ReadonlySet<Route["page"]> = new Set([
  "account",
  "address",
  "alerts",
  "entry",
  "hairSystem",
  "hairSystems",
  "home",
  "invited",
  "issue",
  "payments",
  "photos",
  "privacy",
  "profile",
  "raise",
  "rewards",
  "visit",
  "visits",
]);

/** What a page stands on, from before its code has loaded. */
export const groundOf = (route: Route): "page" | "card" => (ON_GREY.has(route.page) ? "page" : "card");

export function PageLoading({ route }: { route: Route }) {
  return (
    <Shell header={headerOf(route)} tab={tabOf(route)} ground={groundOf(route)}>
      {NAMED_BELOW.has(route.page) && <VisuallyHidden as="h1">{titles[route.page]}</VisuallyHidden>}
      <Loading shape={LISTS.has(route.page) ? "rows" : "page"} />
    </Shell>
  );
}
