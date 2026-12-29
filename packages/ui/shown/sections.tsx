// The library page's column, sections, cards and panels, and the head of a case (./lists.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "../Button.tsx";
import { Card } from "../Card.tsx";
import { CaseHead, caseNameLook } from "../CaseHead.tsx";
import { IconButton } from "../IconButton.tsx";
import { Page } from "../Page.tsx";
import { Panel } from "../Panel.tsx";
import { Section } from "../Section.tsx";
import { SectionHead } from "../SectionHead.tsx";
import { Link } from "../router.tsx";
import { TextLink } from "../TextLink.tsx";
import { FRAME, LISTS } from "./page-words.ts";
import { PAYMENTS, paymentsTable, WithView } from "./tables.tsx";
import { named, nothing, over, pressed, reached, shown, type Sample } from "./sample.tsx";
import { ACTS, LONG_LINE, LONG_NAME, PEOPLE, SAID, STATES } from "./words.ts";
import styles from "./library-page.module.css";

const here = "#library";

const folded = (id: string) => (
  <Panel folded titleId={id} title={LISTS.payments} count={PAYMENTS.length}>
    <WithView>{paymentsTable}</WithView>
  </Panel>
);

export const sections: readonly Sample[] = [
  ...shown("SectionHead", [
    [STATES.rest, () => <SectionHead stands="plain" size="section" title={LISTS.visits} />],
    ["In a card", () => <SectionHead stands="plain" title={LISTS.visits} />],
    ["Over a group of rows", () => <SectionHead size="group" level={3} title={LISTS.visits} />],
    [
      "With a link",
      () => (
        <SectionHead
          stands="plain"
          size="section"
          title={LISTS.visits}
          end={<TextLink to={here}>{ACTS.all}</TextLink>}
        />
      ),
    ],
    [
      "With an icon button",
      () => (
        <SectionHead
          stands="plain"
          size="section"
          title={LONG_LINE}
          end={<IconButton d={VERBS.change} label={ACTS.change} onClick={nothing} />}
        />
      ),
    ],
    ["With a few words", () => <SectionHead stands="plain" title={LISTS.visits} end={FRAME.meta} />],
    ["Under the rule", () => <SectionHead size="card" title={LISTS.visits} end={FRAME.meta} />],
  ]),
  ...shown("Section", [
    [
      STATES.rest,
      () => (
        <Section title={LISTS.visits}>
          <Card>{FRAME.hairLine}</Card>
        </Section>
      ),
    ],
    [
      "With how many",
      () => (
        <Section title={LISTS.visits} count={12} end={<TextLink to={here}>{ACTS.all}</TextLink>}>
          <Card>{FRAME.hairLine}</Card>
        </Section>
      ),
    ],
  ]),
  ...shown("Page", [
    [
      STATES.rest,
      () => (
        <Page>
          <Card>{FRAME.hairLine}</Card>
          <Card>{FRAME.hairLine}</Card>
        </Page>
      ),
    ],
    [
      "A phone’s width, white",
      () => (
        <Page width="app" ground="card">
          <SectionHead stands="plain" size="section" title={LISTS.visits} />
          <Card>{FRAME.hairLine}</Card>
        </Page>
      ),
    ],
  ]),
  ...shown("CaseHead", [
    [
      STATES.rest,
      () => (
        <CaseHead
          title={
            <Link className={caseNameLook} to={here}>
              {PEOPLE.rohan}
            </Link>
          }
          end={SAID.left}
          sub={FRAME.meta}
        />
      ),
    ],
    [
      STATES.long,
      () => (
        <CaseHead
          title={
            <Link className={caseNameLook} to={here}>
              {LONG_NAME}
            </Link>
          }
          end={SAID.left}
        />
      ),
    ],
    [
      "With its kind over the name",
      () => (
        <CaseHead
          lead={LISTS.payments}
          title={
            <Link className={caseNameLook} to={here}>
              {PEOPLE.rohan}
            </Link>
          }
          end={SAID.left}
        />
      ),
    ],
  ]),
  ...shown("Panel", [
    [
      STATES.rest,
      () => (
        <Panel
          titleId="library-panel"
          title={FRAME.hair}
          actions={
            <Button icon={VERBS.change} variant="secondary" size="small">
              {ACTS.change}
            </Button>
          }
        >
          <p className={styles.roomed}>{FRAME.hairLine}</p>
        </Panel>
      ),
    ],
    [
      STATES.lines,
      () => (
        <Panel titleId="library-panel-long" title={LONG_LINE}>
          <p className={styles.roomed}>{FRAME.hairLine}</p>
        </Panel>
      ),
    ],
    [STATES.folded, () => folded("library-folded")],
    over(() => folded("library-folded-over")),
    reached(() => folded("library-folded-reached")),
  ]),
  ...shown("Card", [
    [STATES.rest, () => <Card>{FRAME.hairLine}</Card>],
    ...named("Opens", [
      [STATES.rest, () => <Card to={here}>{FRAME.hairLine}</Card>],
      over(() => <Card to={here}>{FRAME.hairLine}</Card>),
      pressed(() => <Card to={here}>{FRAME.hairLine}</Card>),
      reached(() => <Card to={here}>{FRAME.hairLine}</Card>),
    ]),
    [
      "In a card",
      () => (
        <Card>
          <Card look="tint">{FRAME.hairLine}</Card>
        </Card>
      ),
    ],
    ["Navy", () => <Card look="ink">{FRAME.hairLine}</Card>],
  ]),
];
