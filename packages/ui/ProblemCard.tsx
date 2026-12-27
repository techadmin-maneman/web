// Something wrong that the reader has to deal with (docs/prompts/tech-redesign.md): a job that could not send, a step
// ops sent back, a refusal. A notice of what is wrong (./Notice.tsx), its title and what to do beneath. A card that
// answers what was just done is said at once (`live`); one that is there when a screen opens, as Today's, is read where
// it stands.

import type { ReactNode } from "react";
import { Notice } from "./Notice.tsx";
import { strong } from "./type.ts";

export function ProblemCard({
  title,
  runIn = false,
  children,
  ...rest
}: {
  readonly title: ReactNode;
  /** Opens what is wrong, as a job that could not send; none where the card says all there is. */
  readonly onOpen?: () => void;
  /** Said the moment it appears, as a step refused on Next; not for a card a screen opens with. */
  readonly live?: boolean;
  /** Its title as a heading in the screen's outline, where a reader jumps to it: a client's alerts before a visit. */
  readonly level?: 2 | 3;
  /** Its title run into the words after it, one paragraph: "Client alert: Alcohol wipes irritate the scalp." */
  readonly runIn?: boolean;
  readonly className?: string | undefined;
  /** What happened and what to do, in a line or two. */
  readonly children?: ReactNode;
}) {
  if (!runIn) {
    return (
      <Notice tone="bad" title={title} {...rest}>
        {children}
      </Notice>
    );
  }
  return (
    <Notice tone="bad" {...rest}>
      <span className={strong}>{title}</span> {children}
    </Notice>
  );
}
