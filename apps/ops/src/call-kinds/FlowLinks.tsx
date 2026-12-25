// The flows a refusal names, each a link to its page: "First call and Demo not booked".

import { LinkedNames } from "../lib/LinkedNames.tsx";
import { flowPath } from "../route.ts";

export function FlowLinks({ flows }: { flows: readonly { readonly id: string; readonly name: string }[] }) {
  return <LinkedNames items={flows} to={flowPath} />;
}
