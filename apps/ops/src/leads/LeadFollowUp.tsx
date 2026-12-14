// A lead's Follow-up, the first tab of their page (docs/decisions/0413-leads-for-growth.md): where they stand, where they
// came from, their city, when they are contacted next and who has them; the way to log a contact, mark them lost or
// reopen them; and beneath, what has passed between us, the newest first, with what is to come at its head.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { ChoiceRow, ReadRow } from "@maneman/ui/RecordRows";
import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Timeline, type TimelineItem, type TimelineTone } from "@maneman/ui/Timeline";
import { Toast } from "@maneman/ui/Toast";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { channelNamed } from "@rules/policy/channels.ts";
import { IN_INSTAGRAM } from "@rules/policy/instagram.ts";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { leads as copy } from "../content/leads.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { staffName } from "../lib/who.ts";
import { broughtBy, dayNear, momentTold, nextTold, STEP_TONES, stepWords, whyNext } from "./lead-words.ts";
import { leadsApi, type Lead, type LeadLogItem, type LeadRecord } from "./leads-api.ts";
import { againTold, Reopen } from "./LeadRows.tsx";
import { LogContact } from "./LogContact.tsx";
import { MarkLost } from "./MarkLost.tsx";
import styles from "./leads.module.css";

const words = copy.page;

const nameOf = (by: string | null): string => (by === null ? words.someone : staffName(by));

/** Our words, with whose they were; one given in Instagram's own app names nobody. */
const repliedWords = ({ by, text }: LeadLogItem): string => dotted(by === IN_INSTAGRAM ? null : nameOf(by), text);

/** Who a line is headed by, what it says, and its dot: theirs ringed, ours filled, how they came in green. */
function lineOf(item: LeadLogItem, lead: Lead): { who: string; text: ReactNode; tone: TimelineTone } {
  switch (item.kind) {
    case "contact": {
      const what = item.outcome === null ? null : copy.log.outcomes[item.outcome];
      const how = item.way === null ? null : copy.log.ways[item.way];
      return { who: dotted(how, what), text: dotted(nameOf(item.by), item.text), tone: "ours" };
    }
    case "replied":
      return { who: words.replied[item.wrote_on ?? "whatsapp"], text: repliedWords(item), tone: "ours" };
    case "noted":
      return { who: words.noted, text: dotted(nameOf(item.by), item.text), tone: "ours" };
    case "wrote":
      return { who: words.wrote[item.wrote_on ?? "whatsapp"], text: item.text, tone: "theirs" };
    case "lost":
      return {
        who: words.lost(lead.lost?.label ?? ""),
        text: dotted(item.text, lead.no_contact ? keptWhole(copy.neverContact) : null),
        tone: "ours",
      };
    case "reached_us": {
      const from = item.channel === null ? null : channelNamed(item.channel);
      return { who: words.reached[item.source ?? "form"], text: dotted(from, item.campaign), tone: "done" };
    }
  }
}

/** What is to come, then each thing that has passed, the newest first. */
function linesOf({ lead, log }: LeadRecord, today: string): readonly TimelineItem[] {
  const toCome =
    lead.next === null
      ? []
      : [
          {
            key: "next",
            when: nextTold(lead.next, today),
            who: whyNext(lead) ?? copy.columns.next,
            text: words.toCome(nameOf(lead.owner), lead.next.why === "reply" ? "reply" : null),
            tone: "waiting" as const,
          },
        ];
  const passed = log.map((item) => {
    const { who, text, tone } = lineOf(item, lead);
    return {
      key: `${item.kind} ${item.id}`,
      when: momentTold(item.at, today),
      who,
      tone,
      ...(text === "" || text === null ? {} : { text }),
    };
  });
  return [...toCome, ...passed];
}

/** Who has them, changed by a Growth manager to another of the team. */
function OwnerRow({ record }: { record: LeadRecord }) {
  const { lead, team } = record;
  const mayMove = useAccess().mayCall("POST /api/leads/{id}/owner") && team.length > 0;
  const now = lead.owner === null ? words.owner.none : staffName(lead.owner);
  if (!mayMove) return <ReadRow label={copy.columns.owner} value={now} />;
  const others = lead.owner === null || !team.includes(lead.owner) ? [[lead.owner ?? "", now] as const] : [];
  return (
    <ChoiceRow
      label={copy.columns.owner}
      mayChange
      value={lead.owner ?? ""}
      choices={[...others, ...team.map((email) => [email, staffName(email)] as const)]}
      save={async (email) => {
        if (email === "" || email === lead.owner) return null;
        const answer = await leadsApi.moveTo(lead.id, email);
        return answer.ok ? null : errorText(words.owner.errors, answer);
      }}
    />
  );
}

/** When they are contacted next, and that they asked us not to; or, for one lost, when that was and when we try again. */
function NextRows({ lead }: { lead: Lead }) {
  const today = todayInIndia(apiNow());
  if (lead.lost !== null)
    return (
      <>
        <ReadRow label={copy.columns.why} value={lead.lost.label} />
        <ReadRow label={words.lostOn} value={dayNear(indiaDate(lead.lost.at), today)} />
        <ReadRow label={copy.columns.again} value={againTold(lead, today) ?? <NoValue />} />
      </>
    );
  const { next, no_contact: never, was_lost: was } = lead;
  const none = never ? null : words.noFollowUp;
  const set = next === null ? none : dotted(nextTold(next, today), whyNext(lead));
  return (
    <>
      <ReadRow label={copy.columns.next} value={dotted(set, never ? keptWhole(copy.neverContact) : null)} />
      {typeof was?.objection === "string" && <ReadRow label={copy.columns.words} value={was.objection} />}
    </>
  );
}

/** Which of the two forms is open. */
type Open = "contact" | "lost" | null;

function Actions(props: {
  lead: Lead;
  onOpen: (open: Open) => void;
  /** The button of each form, which the keyboard goes back to as it closes. */
  openers: Readonly<Record<NonNullable<Open>, ReturnType<typeof useAskFocus>["opener"]>>;
  onReopened: () => void;
}) {
  const { lead, onOpen } = props;
  const access = useAccess();
  const mayLose = access.mayCall("POST /api/clients/{id}/lost");
  if (lead.lost !== null) return mayLose && <Reopen lead={lead} onReopened={props.onReopened} />;
  return (
    <>
      {access.mayCall("POST /api/leads/{id}/contacts") && (
        <Button
          ref={props.openers.contact}
          icon={ACTION_ICONS.phoneOutgoing}
          variant="primary"
          size="small"
          onClick={() => {
            onOpen("contact");
          }}
        >
          {copy.log.open}
        </Button>
      )}
      {mayLose && (
        <Button
          ref={props.openers.lost}
          icon={ACTION_ICONS.userX}
          variant="outline"
          size="small"
          onClick={() => {
            onOpen("lost");
          }}
        >
          {copy.lost.open}
        </Button>
      )}
    </>
  );
}

/** The form that is open, if either is. */
function OpenForm(props: { open: Open; record: LeadRecord; onDone: (said: string) => void; onClose: () => void }) {
  const { lead, choices } = props.record;
  if (props.open === "contact")
    return (
      <LogContact
        lead={lead}
        choices={choices}
        onSaved={() => {
          props.onDone(copy.log.saved);
        }}
        onClose={props.onClose}
      />
    );
  if (props.open === "lost")
    return (
      <MarkLost
        lead={lead}
        choices={choices}
        onSaved={() => {
          props.onDone(copy.lost.saved);
        }}
        onClose={props.onClose}
      />
    );
  return null;
}

function FollowUp(props: { readonly record: LeadRecord; readonly city: ReactNode }) {
  const { record } = props;
  const { lead } = record;
  const [open, setOpen] = useState<Open>(null);
  const [said, say] = useSaid();
  const { opener: contact } = useAskFocus(open === "contact");
  const { opener: lost } = useAskFocus(open === "lost");
  // Marked lost or reopened, the button pressed goes as the page is read again: the keyboard goes to what takes its place.
  const panel = useRef<HTMLElement>(null);
  const isLost = lead.lost !== null;
  const was = useRef(isLost);
  useEffect(() => {
    if (was.current === isLost) return;
    was.current = isLost;
    if (document.activeElement === document.body)
      panel.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [isLost]);
  const close = () => {
    setOpen(null);
  };
  const done = (what: string) => {
    close();
    say(what);
  };
  const lines = linesOf(record, todayInIndia(apiNow()));
  return (
    <>
      <Panel
        ref={panel}
        titleId="lead-follow-up"
        title={words.title}
        actions={
          <Actions
            lead={lead}
            openers={{ contact, lost }}
            onOpen={(what) => {
              say(null);
              setOpen(what);
            }}
            onReopened={() => {
              say(copy.lost.reopened);
            }}
          />
        }
      >
        <SettingPairs>
          <ReadRow label={copy.columns.step} value={<Badge tone={STEP_TONES[lead.step]}>{stepWords(lead)}</Badge>} />
          <ReadRow label={copy.columns.source} value={broughtBy(lead)} />
          {props.city}
          <NextRows lead={lead} />
          <OwnerRow record={record} />
        </SettingPairs>
      </Panel>
      <Panel titleId="lead-log" title={words.contacts}>
        {lines.length === 0 ? (
          <EmptyState look="panel" line={words.nothing} />
        ) : (
          <div className={styles.log}>
            <Timeline items={lines} />
            {record.more && <p className={styles.earlier}>{words.more}</p>}
          </div>
        )}
      </Panel>
      <OpenForm open={open} record={record} onDone={done} onClose={close} />
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </>
  );
}

/** `city`, the row their page draws their city by, as Edit client does. */
export function LeadFollowUp({ clientId, city }: { readonly clientId: string; readonly city: ReactNode }) {
  const read = useCallback(() => leadsApi.lead(clientId), [clientId]);
  const [loaded, retry] = useLoad(read, `lead ${clientId}`);
  if (loaded.state === "loaded") return <FollowUp record={loaded.value} city={city} />;
  return (
    <Panel titleId="lead-follow-up" title={words.title}>
      {loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
    </Panel>
  );
}
