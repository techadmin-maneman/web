// A lead's Follow-up, a tab of their page (docs/decisions/0413-leads-for-growth.md): where they stand, where they
// came from, their city, when they are contacted next and who has them; and the way to log a contact, mark them lost or
// reopen them. What has passed between us is on their Timeline (../clients/Timeline.tsx).

import { isFocusFree } from "@maneman/ui/arrival";
import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { Fact } from "@maneman/ui/DescriptionList";
import { SettingPairs, ValueRow } from "@maneman/ui/ValueRow";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toast } from "@maneman/ui/Toast";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useLoad } from "@maneman/ui/useLoad";
import { plainDay } from "@maneman/web-kit/plain-date";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useEffect, useRef, useState } from "react";
import { leads as copy } from "../content/leads.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { staffName } from "../lib/who.ts";
import { stepWords } from "../lib/lead-standing.ts";
import { broughtBy, nextTold, whyNext } from "./lead-words.ts";
import { leadsApi, type Lead, type LeadRecord } from "./leads-api.ts";
import { againTold, Reopen } from "./LeadRows.tsx";
import { LogContact } from "./LogContact.tsx";
import { MarkLost } from "./MarkLost.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

const words = copy.page;

/** Who has them, changed by a Growth manager to another of the team. */
function OwnerRow({ record }: { record: LeadRecord }) {
  const { lead, team } = record;
  const mayMove = useAccess().mayCall("POST /api/leads/{id}/owner") && team.length > 0;
  const now = lead.owner === null ? words.owner.none : staffName(lead.owner);
  if (!mayMove) return <Fact term={copy.columns.owner} details={now} />;
  const others = lead.owner === null || !team.includes(lead.owner) ? [[lead.owner ?? "", now] as const] : [];
  return (
    <ValueRow
      kind="choice"
      label={copy.columns.owner}
      mayChange
      value={lead.owner ?? ""}
      undo={lead.owner === null ? false : undefined}
      choices={[...others, ...team.map((email) => [email, staffName(email)] as const)]}
      save={async (email) => {
        if (email === "") return errorText(words.owner.errors, { code: "invalid_request" });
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
        <Fact term={copy.columns.why} details={lead.lost.label} />
        <Fact term={words.lostOn} details={keptWhole(plainDay(indiaDate(lead.lost.at)))} />
        <Fact term={copy.columns.again} details={againTold(lead) ?? <NoValue />} />
      </>
    );
  const { next, no_contact: never, was_lost: was } = lead;
  const none = never ? null : words.noFollowUp;
  const set = next === null ? none : dotted(nextTold(next, today), whyNext(lead));
  return (
    <>
      <Fact term={copy.columns.next} details={dotted(set, never ? keptWhole(copy.neverContact) : null)} />
      {typeof was?.objection === "string" && <Fact term={copy.columns.words} details={was.objection} />}
    </>
  );
}

/** Which of the two forms is open. */
type Open = "contact" | "lost" | null;

function Actions(props: {
  lead: Lead;
  onOpen: (open: Open) => void;
  /** The button of each form, which the keyboard goes back to as it closes. */
  openers: Readonly<Record<NonNullable<Open>, ReturnType<typeof useAskFocus<HTMLButtonElement>>["opener"]>>;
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
          icon={VERBS.takeOut}
          variant="secondary"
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

function FollowUp({ record }: { readonly record: LeadRecord }) {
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
    if (isFocusFree()) panel.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [isLost]);
  const close = () => {
    setOpen(null);
  };
  const done = (what: string) => {
    close();
    say(what);
  };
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
          <Fact
            term={copy.columns.step}
            details={<Badge tone={STATE_TONES.lead[lead.step]}>{stepWords(lead)}</Badge>}
          />
          <Fact term={copy.columns.source} details={broughtBy(lead)} />
          <NextRows lead={lead} />
          <OwnerRow record={record} />
        </SettingPairs>
      </Panel>
      <OpenForm open={open} record={record} onDone={done} onClose={close} />
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </>
  );
}

export function LeadFollowUp({ clientId }: { readonly clientId: string }) {
  const read = useCallback(() => leadsApi.lead(clientId), [clientId]);
  const [loaded, retry] = useLoad(read, `lead ${clientId}`);
  if (loaded.state === "loaded") return <FollowUp record={loaded.value} />;
  return (
    <Panel titleId="lead-follow-up" title={words.title}>
      {loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
    </Panel>
  );
}
