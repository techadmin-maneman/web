// Your hair system (design/client-redesign, the piece screen; docs/decisions/0253-replacement-when-due-and-change-of-
// hair-system.md): the one worn now, ours or another brand's (ADR 0425), when it was fitted, when it is due to be
// replaced and serviced, and when its replacement opens; what a replacement involves, booked here once it may be (ADR
// 0086); every one worn before, ours from the visits that fitted them; and the four to compare.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NumberedSteps } from "@maneman/ui/NumberedSteps";
import { TextLink } from "@maneman/ui/TextLink";
import { Timeline, type TimelineItem } from "@maneman/ui/Timeline";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { fullDate, fullMonth, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import type { components } from "../api-schema.ts";
import { api, type Me, type VisitSummary } from "../api.ts";
import { BookButton } from "../booking/index.ts";
import { hairSystems, messages, replacement, titles } from "../content.ts";
import { Shell } from "../frame/Shell.tsx";
import { visitName } from "../lib/visit.ts";
import { useSession } from "../session.ts";
import { theirsOf, wornOf } from "../lib/counts.ts";
import { HoldsPlace } from "./HoldsPlace.tsx";
import { monthsWorn } from "./month-worn.ts";
import { theirName, theirSpan } from "./their-patch.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./hair-system.module.css";

type TheirPatch = components["schemas"]["TheirPatch"];

interface Fact {
  readonly term: string;
  readonly details: string;
}

/** The one worn now: its name, and what is known of it. */
function WearingNow({ name, facts }: { name: string; facts: readonly Fact[] }) {
  return (
    <section aria-labelledby="worn">
      <p className={typeLook("secondary", styles.eyebrow)}>{hairSystems.wearing}</p>
      <h2 className={typeLook("card", styles.name)} id="worn">
        {name}
      </h2>
      <DescriptionList items={facts} />
    </section>
  );
}

/** A fact where it is known, and no row for it where it is not. */
const known = (term: string, details: string | null): Fact[] => (details === null ? [] : [{ term, details }]);
const dated = (day: string | null | undefined): string | null => (day ? fullDate(day) : null);
const inMonth = (month: string | null): string | null => (month === null ? null : fullMonth(month));

function Theirs({ patch }: { patch: NonNullable<Me["own_hair_patch"]> }) {
  const copy = hairSystems;
  return (
    <WearingNow
      name={theirName(patch)}
      facts={[
        ...known(copy.fitted, inMonth(patch.fitted_month)),
        ...known(copy.replaceDue, inMonth(patch.ends_month)),
        ...known(copy.lastService, dated(patch.last_service_on)),
        ...known(copy.nextDue, dated(patch.next_service_on)),
      ]}
    />
  );
}

function Worn({ worn, open }: { worn: NonNullable<Me["hair_system"]>; open: boolean }) {
  const copy = hairSystems;
  const { me } = useSession();
  // Its service visit's price, where the client may book one.
  const service = me.booking.services.find((each) => each.type === "service" && each.tier === worn.package);
  return (
    <WearingNow
      name={worn.name}
      facts={[
        { term: copy.fitted, details: fullDate(worn.fitted_on) },
        { term: copy.replaceDue, details: fullDate(worn.due_on) },
        { term: copy.lastService, details: dated(worn.last_service_on) ?? copy.noneYet },
        ...known(copy.nextDue, dated(worn.next_service_on)),
        ...known(copy.service, service === undefined ? null : copy.perVisit(rupees(service.price.amount))),
        { term: copy.replacement, details: open ? copy.openNow : copy.opens(fullDate(worn.replacement_opens_on)) },
      ]}
    />
  );
}

/** Each fitting done, newest first: from its day to the next one's, or to now for the one worn. */
function fittings(past: readonly VisitSummary[], today: string): TimelineItem[] {
  const fitted = past.filter(
    (visit) => (visit.type === "first_fit" || visit.type === "replacement") && visit.status === "completed",
  );
  return fitted.map((visit, index) => {
    const next = fitted[index - 1];
    return {
      key: visit.id,
      when: hairSystems.span(
        fullDate(visit.date),
        next === undefined ? null : fullDate(next.date),
        monthsWorn(visit.date, next?.date ?? today),
      ),
      who: visit.service ?? visitName(visit.type),
      text: <TextLink to={`/visits/${visit.id}`}>{hairSystems.fittingVisit}</TextLink>,
      tone: index === 0 ? "ours" : "theirs",
    };
  });
}

/** Each of another brand's, newest first, the one worn now marked as ours is; none from an API rolled back. */
const theirs = (patches: readonly TheirPatch[] | undefined, today: string): TimelineItem[] =>
  (patches ?? []).map((patch) => ({
    key: patch.id,
    when: theirSpan(patch, today),
    who: theirName(patch),
    text: "",
    tone: patch.came_off === null ? "ours" : "theirs",
  }));

/** `isComing`: they wear one, so there is something to list. */
function WornBefore({ today, isComing }: { today: string; isComing: boolean }) {
  const [loaded] = useLoad(api.visits);
  // Theirs came before ours: once we fit someone, they wear ours.
  const items =
    loaded.state === "loaded"
      ? [...fittings(loaded.value.past, today), ...theirs(loaded.value.their_patches, today)]
      : [];
  const head = (
    <SectionHead size="group" stands="plain" id="worn-before" title={hairSystems.worn} className={styles.section} />
  );
  if (items.length === 0) return isComing ? <HoldsPlace title={head} empty={loaded.state !== "loading"} /> : null;
  return (
    <section aria-labelledby="worn-before">
      {head}
      <Timeline items={items} />
    </section>
  );
}

export function HairSystemScreen() {
  const { me } = useSession();
  const worn = wornOf(me);
  const own = theirsOf(me);
  const open = me.booking.types.includes("replacement");
  const offered = me.booking.next?.type === "replacement" ? me.booking.next : null;
  const book = open ? (
    <BookButton
      className={styles.book}
      type="replacement"
      label={replacement.book}
      message={messages.bookReplacement}
      tier={offered?.tier}
      offer={offered === null ? undefined : { date: offered.date, window: offered.window }}
    />
  ) : undefined;
  return (
    <Shell header={{ kind: "back", title: titles.hairSystem, to: "/" }} tab={null} footer={book}>
      <div className={styles.page}>
        {own !== null && <Theirs patch={own} />}
        {own === null && worn === null && <p className={styles.none}>{hairSystems.none}</p>}
        {own === null && worn !== null && <Worn worn={worn} open={open} />}
        {own === null && (
          <section aria-labelledby="involves">
            <SectionHead
              size="group"
              stands="plain"
              id="involves"
              title={replacement.title}
              className={styles.section}
            />
            <NumberedSteps className={styles.steps} steps={replacement.lines} />
          </section>
        )}
        <WornBefore today={todayInIndia(apiNow())} isComing={own !== null || worn !== null} />
        <ListRows>
          <ListRow
            icon={CLIENT_ICONS.layers}
            title={hairSystems.compare}
            meta={own === null ? hairSystems.compareMeta : undefined}
            to="/hair-patches"
          />
        </ListRows>
      </div>
    </Shell>
  );
}
