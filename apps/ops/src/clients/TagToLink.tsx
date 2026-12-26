// Tagging a client to the campaign link ops know brought them (docs/decisions/0421-one-campaign-link-a-person.md): the
// links found by name, city or code, one of them picked, retired ones too; and the tag changed or taken off, which puts
// back what was recorded.

import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ChoiceCard } from "@maneman/ui/ChoiceCard";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Fieldset } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import { Refused } from "@maneman/ui/Refusal";
import { SearchInput } from "@maneman/ui/SearchInput";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Button } from "@maneman/ui/Button";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { LIST_TOOLS } from "@maneman/ui/words";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useCallback, useId, useState } from "react";
import { campaignLinks } from "../content/campaign-links.ts";
import { foundUs } from "../content/found-us.ts";
import { dayOf } from "../cohorts/index.ts";
import { clientsApi, type ClientAttribution, type TagLink } from "./clients-api.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./tag-to-link.module.css";

const copy = foundUs.tagging;

/** "Society · Gurgaon · 12 Sep" */
const aboutLink = (link: TagLink) =>
  [campaignLinks.kinds[link.kind], link.city, dayOf(link.created_at)].filter((word) => word !== null).join(" · ");

const matches = (link: TagLink, typed: string) =>
  `${link.name} ${link.code} ${link.city ?? ""}`.toLowerCase().includes(typed.trim().toLowerCase());

/** The links, narrowed as a name, a city or a code is typed, each to pick. */
function LinkChoices(props: {
  links: readonly TagLink[];
  typed: string;
  onType: (typed: string) => void;
  picked: string | null;
  onPick: (id: string) => void;
  busy: boolean;
}) {
  const found = props.links.filter((link) => matches(link, props.typed));
  return (
    <div className={styles.stack}>
      <SearchInput label={campaignLinks.find} value={props.typed} onChange={props.onType} />
      {found.length === 0 ? (
        <EmptyState look="panel" line={LIST_TOOLS.none(props.typed)} />
      ) : (
        <Fieldset legend={campaignLinks.title}>
          <div className={styles.stack}>
            {found.map((link) => (
              <ChoiceCard
                key={link.id}
                name="link"
                look="round"
                checked={props.picked === link.id}
                disabled={props.busy}
                onChange={() => {
                  props.onPick(link.id);
                }}
              >
                <span className={styles.link}>
                  <span className={styles.words}>
                    <span>{link.name}</span>
                    <span className={typeLook("secondary")}>{aboutLink(link)}</span>
                  </span>
                  {link.retired_at !== null && <Badge tone="neutral">{campaignLinks.states.retired}</Badge>}
                </span>
              </ChoiceCard>
            ))}
          </div>
        </Fieldset>
      )}
    </div>
  );
}

interface Tagging {
  readonly clientId: string;
  readonly name: string;
  /** The tag they have; null for none. */
  readonly tag: ClientAttribution["tag"];
  /** What was recorded of their first touch, in words; null for nothing. */
  readonly recorded: string | null;
  readonly onClose: () => void;
  /** What was done, once it is. */
  readonly onDone: (said: string) => void;
}

/** The pick on its way to us, one at a time, and why the last was refused. */
function useTagging({ clientId, tag, onDone }: Tagging, links: readonly TagLink[]) {
  const now = tag?.link_id ?? null;
  const [picked, setPicked] = useState(now);
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<Failure | null>(null);
  /** How often a pick or a save has closed the question under the foot's Remove, whose room would hide a refusal. */
  const [closed, setClosed] = useState(0);
  const [busy, once] = useOneAtATime();
  const close = () => {
    setClosed((times) => times + 1);
  };
  const chosen = links.find((link) => link.id === picked);
  return {
    picked,
    typed,
    refused,
    busy,
    closed,
    ready: chosen !== undefined && picked !== now,
    /** Told as the question opens, which takes the room a refusal stood in. */
    forget: () => {
      setRefused(null);
    },
    pick: (id: string) => {
      close();
      setRefused(null);
      setPicked(id);
    },
    /** A pick the words typed hide is let go, so what is saved is always in view. */
    type: (words: string) => {
      setTyped(words);
      if (chosen !== undefined && !matches(chosen, words)) setPicked(now);
    },
    save: () =>
      once(async () => {
        if (chosen === undefined || picked === now) return;
        close();
        setRefused(null);
        const answer = await clientsApi.tagToLink(clientId, chosen.id);
        if (answer.ok) onDone(copy.tagged(chosen.name));
        else setRefused(answer);
      }),
  };
}

/** Whether their tag is being taken off, and what takes it off. */
function useRemoval(clientId: string) {
  const [removing, setRemoving] = useState(false);
  const removal = async () => {
    setRemoving(true);
    const answer = await clientsApi.untag(clientId);
    setRemoving(false);
    return answer;
  };
  return [removing, removal] as const;
}

export function TagToLink(props: Tagging) {
  const { clientId, name, recorded } = props;
  const form = useId();
  const read = useCallback(() => clientsApi.tagLinks(clientId), [clientId]);
  const [loaded, retry] = useLoad(read);
  const links = loaded.state === "loaded" ? loaded.value.links : [];
  const tagging = useTagging(props, links);
  const [removing, removal] = useRemoval(clientId);
  // The question opened, by how often one had been closed: a pick or a save closes it too.
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const foot = (
    <>
      {/* The question on taking the tag off has a Cancel of its own. */}
      {askedAt !== tagging.closed && <CancelButton disabled={tagging.busy || removing} onClick={props.onClose} />}
      {props.tag !== null && (
        <DeleteAction
          key={tagging.closed}
          beside
          icon={VERBS.delete}
          size="control"
          tone="danger"
          name={name}
          disabled={tagging.busy}
          words={{ ...copy.removing, warning: () => copy.removing.warning(recorded) }}
          send={removal}
          onAsking={(asking) => {
            setAskedAt(asking ? tagging.closed : null);
            if (asking) tagging.forget();
          }}
          refusal={(code) => errorText(foundUs.errors, { code })}
          onDeleted={() => {
            props.onDone(copy.removed);
          }}
        />
      )}
      <Button
        type="submit"
        variant="primary"
        form={form}
        busy={tagging.busy}
        busyLabel={copy.saving}
        settling={removing}
        disabled={!tagging.ready}
      >
        {copy.save}
      </Button>
    </>
  );
  return (
    <Drawer
      title={copy.title(name)}
      busy={tagging.busy}
      onClose={props.onClose}
      foot={links.length > 0 ? foot : undefined}
    >
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && links.length === 0 && <EmptyState look="panel" line={campaignLinks.none} />}
      {links.length > 0 && (
        <form
          id={form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void tagging.save();
          }}
        >
          <LinkChoices
            links={links}
            typed={tagging.typed}
            onType={tagging.type}
            picked={tagging.picked}
            onPick={tagging.pick}
            busy={tagging.busy || removing}
          />
          <Refused failed={tagging.refused} errors={foundUs.errors} />
        </form>
      )}
    </Drawer>
  );
}
