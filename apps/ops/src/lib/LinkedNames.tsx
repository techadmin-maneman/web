// Things named in a sentence, each a link to its page: "First call and Demo not booked".

import { textLinkLook } from "@maneman/ui/TextLink";
import { Fragment } from "react";
import { OpsLink } from "../frame/Shell.tsx";

export function LinkedNames<Id extends string>(props: {
  readonly items: readonly { readonly id: Id; readonly name: string }[];
  readonly to: (id: Id) => string;
}) {
  const { items, to } = props;
  const parts = new Intl.ListFormat("en-GB", { type: "conjunction" }).formatToParts(items.map(({ id }) => id));
  return parts.map(({ type, value }, at) => {
    const item = type === "element" ? items.find(({ id }) => id === value) : undefined;
    if (item === undefined) return <Fragment key={at}>{value}</Fragment>;
    return (
      <OpsLink key={at} className={textLinkLook({ compact: true })} to={to(item.id)}>
        {item.name}
      </OpsLink>
    );
  });
}
