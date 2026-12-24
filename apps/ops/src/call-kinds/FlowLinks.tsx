// The flows a refusal names, each a link to its page: "First call and Demo not booked".

import { textLinkLook } from "@maneman/ui/TextLink";
import { Fragment } from "react";
import { OpsLink } from "../frame/Shell.tsx";
import { flowPath } from "../route.ts";

export function FlowLinks({ flows }: { flows: readonly { readonly id: string; readonly name: string }[] }) {
  const parts = new Intl.ListFormat("en-GB", { type: "conjunction" }).formatToParts(flows.map(({ id }) => id));
  return parts.map(({ type, value }, at) => {
    const flow = type === "element" ? flows.find(({ id }) => id === value) : undefined;
    if (flow === undefined) return <Fragment key={at}>{value}</Fragment>;
    return (
      <OpsLink key={at} className={textLinkLook({ compact: true })} to={flowPath(flow.id)}>
        {flow.name}
      </OpsLink>
    );
  });
}
