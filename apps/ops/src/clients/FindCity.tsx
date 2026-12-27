// The box that finds a city by its name (./CityRow.tsx): the cities we come to and those of ours we do not yet, until
// something is typed, then any in India whose name starts so. What choosing it does is said beneath, before Save.

import type { FieldControl } from "@maneman/ui/Field";
import { SearchMenu, type SearchGroup } from "@maneman/ui/SearchMenu";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { useEffect, useRef } from "react";
import { clientCity as copy } from "../content/client-city.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./city-row.module.css";
import { clientsApi } from "./clients-api.ts";

/** What the box holds, and the city chosen from it: none while a name is being typed. */
export interface CityDraft {
  readonly text: string;
  readonly chosen: { readonly name: string; readonly waits: boolean } | null;
}

interface FindProps {
  /** What the row gives its box, which marks it where Save was refused. */
  readonly control: FieldControl;
  readonly draft: CityDraft;
  readonly onDraft: (next: CityDraft) => void;
  /** Whether we may message them as we launch somewhere; null where who they are is not known yet. */
  readonly hears: boolean | null;
  /** The cities they wait for already, by a pincode or by the city alone. */
  readonly waitsIn: readonly string[];
  /** Among a form's other boxes: the keyboard stays where it is, and the cities open over the page as the box is used. */
  readonly inForm?: boolean;
}

type Cities = Extract<Awaited<ReturnType<typeof clientsApi.citiesToFind>>, { ok: true }>["body"];

/** The most cities we do not serve listed at once: a letter more finds the rest. */
const MOST = 6;

function groupsOf(cities: Cities, typed: string, choose: (name: string, waits: boolean) => void): SearchGroup[] {
  const sought = typed.trim().toLowerCase();
  const found = (name: string) => name.toLowerCase().startsWith(sought);
  const waitlist = cities.waitlist.filter((city) => (sought === "" ? city.ours : found(city.name)));
  return [
    {
      key: "served",
      name: copy.served,
      results: cities.served.filter(found).map((name) => ({
        key: name,
        label: name,
        onChoose: () => {
          choose(name, false);
        },
      })),
    },
    {
      key: "waitlist",
      name: copy.waitlist,
      results: waitlist.slice(0, MOST).map(({ name, state }) => ({
        key: name,
        label: name,
        // A name two places share already says its state.
        detail: state === null || name.endsWith(`, ${state}`) ? undefined : state,
        onChoose: () => {
          choose(name, true);
        },
      })),
    },
  ];
}

function Find({
  cities,
  control,
  draft,
  onDraft,
  hears,
  waitsIn,
  inForm = false,
}: FindProps & { readonly cities: Cities }) {
  const box = useRef<HTMLInputElement>(null);
  // The row gives the keyboard to its box as it opens, and this one comes after it.
  useEffect(() => {
    if (!inForm) box.current?.focus();
  }, [inForm]);
  const { text, chosen } = draft;
  return (
    <>
      <SearchMenu
        label={copy.find}
        value={text}
        onChange={(typed) => {
          onDraft({ text: typed, chosen: null });
        }}
        groups={groupsOf(cities, text, (name, waits) => {
          onDraft({ text: name, chosen: { name, waits } });
        })}
        none={copy.none}
        {...(inForm && chosen === null ? {} : { open: chosen === null })}
        control={control}
        inputRef={box}
        className={inForm ? styles.inForm : undefined}
      />
      {chosen?.waits === true && (
        <p className={typeLook("body", styles.willDo)} role="status">
          {waitsIn.includes(chosen.name) ? copy.alreadyWaits(chosen.name) : copy.joins(chosen.name, hears)}
        </p>
      )}
    </>
  );
}

export function FindCity(props: FindProps) {
  const [loaded, retry] = useLoad(clientsApi.citiesToFind);
  if (loaded.state === "loaded") return <Find {...props} cities={loaded.value} />;
  // Among a form's boxes it comes shut, a box alone; in a row of its own it comes with its cities open beneath it.
  if (loaded.state === "loading" && props.inForm === true) return <PanelLoading shape="box" />;
  return (
    <div className={styles.coming}>
      {loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
    </div>
  );
}
