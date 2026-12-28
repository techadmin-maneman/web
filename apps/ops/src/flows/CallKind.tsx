// The kind of a call, in its drawer (./CallDrawer.tsx): changed where it reads, over what that kind finds out and what
// it is told of the person, which are changed on the kind's own page.

import { Badge } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { ValueRow } from "@maneman/ui/ValueRow";
import { ReadRow } from "@maneman/ui/RecordRows";
import { textLinkLook } from "@maneman/ui/TextLink";
import { typeLook } from "@maneman/ui/type";
import { errorText } from "@maneman/web-kit/refusal";
import type { Ask } from "@rules/policy/flow-asks.ts";
import { callKinds } from "../content/call-kinds.ts";
import { callSaid as copy } from "../content/call-said.ts";
import { editing } from "../content/flow-drawers.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { kindPath, settingsPath } from "../route.ts";
import { kindOf } from "./call-kind.ts";
import type { Keep } from "./CallTimes.tsx";
import { saysType, type Kinds } from "./finds.ts";
import styles from "./step-drawer.module.css";

const NONE_NEW: ReadonlySet<string> = new Set();

interface KindProps {
  readonly kinds: Kinds;
  /** The kind the words shown are of; undefined for ones written before there were kinds. */
  readonly kind: string | undefined;
}

/** Its name, the way to its page for whoever may open that. */
function KindLink({ kind }: { readonly kind: Kinds[number] }) {
  if (!useAccess().mayCall("GET /api/call-kinds/{kind}")) return kind.name;
  return (
    <OpsLink className={textLinkLook({ tight: true })} to={kindPath(kind.id)}>
      {kind.name}
    </OpsLink>
  );
}

/** The way to where a kind is approved, for whoever may open that. */
export function KindsWay() {
  if (!useAccess().mayCall("GET /api/call-kinds")) return null;
  return (
    <OpsLink className={textLinkLook({ tight: true })} to={settingsPath("kinds-of-call")}>
      {callKinds.title}
    </OpsLink>
  );
}

export function CallKindRow({
  kinds,
  kind: id,
  keep,
  hidden,
}: KindProps & { readonly keep: Keep<{ readonly call_kind: string }> | null; readonly hidden: boolean }) {
  const kind = kindOf(kinds, id);
  const choices = kinds.map((each) => [each.id, each.name] as const);
  const save = async (chosen: string): Promise<string | null> => {
    if (chosen === "") return copy.errors.kind;
    if (keep === null || chosen === kind?.id) return null;
    const answer = await keep({ call_kind: chosen });
    return answer.ok ? null : errorText(copy.errors, answer);
  };
  return (
    <div className={classes(form.record, styles.kind)} hidden={hidden}>
      <ValueRow
        kind="choice"
        undo={false}
        label={copy.kind.label}
        mayChange={keep !== null && kinds.length > 0}
        value={kind?.id ?? ""}
        shown={kind === undefined ? copy.kind.none : <KindLink kind={kind} />}
        now={kind?.name ?? copy.kind.none}
        choices={kind === undefined ? [["", editing.choose], ...choices] : choices}
        save={save}
      />
    </div>
  );
}

/** What a call finds out; `added` has the keys of what the flow was published without. */
export function FindsOut({
  asks,
  added = NONE_NEW,
  inForm = false,
}: {
  readonly asks: readonly Ask[];
  readonly added?: ReadonlySet<string>;
  /** Among a form's boxes, which no rule divides. */
  readonly inForm?: boolean;
}) {
  if (asks.length === 0) return null;
  return (
    <section className={classes(inForm ? form.wide : form.group, styles.finds)}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.finds.title}</h3>
      <dl className={styles.answers}>
        {asks.map((ask) => (
          <div key={ask.key} className={styles.answer}>
            <dt className={typeLook("body")}>
              {ask.name} {added.has(ask.key) && <Badge tone="attention">{copy.finds.isNew}</Badge>}
            </dt>
            <dd className={typeLook("body")}>{saysType(ask)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** What a call is told of the person; nothing for one of no kind, which is told what every call was before. */
export function ToldRow({ kinds, kind: id }: KindProps) {
  const kind = kindOf(kinds, id);
  if (kind === undefined) return null;
  const told = kind.told.map((detail) => callKinds.detailsAlone[detail] ?? callKinds.details[detail]).join(", ");
  return <ReadRow label={copy.told} value={told === "" ? callKinds.told.none : told} />;
}
