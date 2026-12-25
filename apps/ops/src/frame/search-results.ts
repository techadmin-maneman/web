// What the console's search finds (./Search.tsx, ./SearchSheet.tsx): clients by part of a name or four digits of a
// number, technicians by name, then the pages the person may open, Settings' among them; before anything is typed, the
// clients opened this session.

import { go } from "@maneman/ui/router";
import type { SearchGroup, SearchState } from "@maneman/ui/SearchMenu";
import { hasName } from "@rules/lib/person-name.ts";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { shell } from "../content.ts";
import { useAccess, useMayCall } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { recentClients } from "../lib/client-search.ts";
import { useClientsFound } from "../lib/clients-found.ts";
import { phoneWords } from "../lib/phone.ts";
import {
  mayOpen,
  mayOpenSetting,
  personPath,
  SECTION_NAMES,
  SECTIONS,
  SETTINGS_PAGE_NAMES,
  SETTINGS_PAGES,
  settingsPath,
  technicianPath,
} from "../route.ts";

const words = shell.palette;

type Named = readonly { readonly id: string; readonly name: string }[];

/** The roster, read once for this load of the console, and only once something is typed: never on a page's opening. */
let roster: Promise<Named> | null = null;

function rosterOnce(): Promise<Named> {
  roster ??= api.roster().then((answer) => {
    if (answer.ok) return [...answer.body.technicians, ...answer.body.switched_off];
    roster = null;
    return [];
  });
  return roster;
}

/** The technicians, for those who may read the roster, once the search is in use. */
function useTechnicians(wanted: boolean): Named {
  const [technicians, setTechnicians] = useState<Named>([]);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    void rosterOnce().then((named) => {
      if (current) setTechnicians(named);
    });
    return () => {
      current = false;
    };
  }, [wanted]);
  return technicians;
}

/** The lists someone found may be in, each heading its own: Clients, Leads, or neither once marked not a client. */
const LISTS = ["clients", "leads", "neither"] as const;

function listOf(inClients: boolean, notAClient: boolean): (typeof LISTS)[number] {
  if (notAClient) return "neither";
  return inClients ? "clients" : "leads";
}

/** What the words find, in the order the panel lists them: clients, leads, technicians, then pages. */
export function useResults(
  text: string,
  onGo: () => void,
): { readonly groups: SearchGroup[]; readonly state: SearchState } {
  const mayCall = useMayCall();
  const access = useAccess();
  const asked = text.trim().toLowerCase();
  const open = (to: string) => () => {
    onGo();
    go(to);
  };
  const { clients: found, state } = useClientsFound(text, access.mayCall("POST /api/clients/find"));
  const people =
    asked === ""
      ? recentClients().map((each) => ({
          key: each.id,
          label: each.name,
          onChoose: open(personPath(each.id)),
          list: listOf(each.inClients ?? true, each.notAClient === true),
        }))
      : found.map((each) => ({
          key: each.id,
          label: calledOf(each.name, each.mobile),
          ...(hasName(each.name) ? { detail: phoneWords(each.second_number ?? each.mobile) } : {}),
          onChoose: open(personPath(each.id)),
          list: listOf(each.in_clients, each.not_a_client),
        }));
  const technicians = useTechnicians(access.mayCall("GET /api/technicians") && asked !== "")
    .filter((each) => asked !== "" && each.name.toLowerCase().includes(asked))
    .map((each) => ({ key: each.id, label: each.name, onChoose: open(technicianPath(each.id)) }));
  // A page is found by its own name: Settings' pages are not all found by "se".
  const pages = [
    ...SECTIONS.filter((each) => mayOpen(mayCall, each.page)).map((each) => ({
      key: each.page,
      name: SECTION_NAMES[each.page],
      label: SECTION_NAMES[each.page],
      onChoose: open(each.path),
    })),
    ...SETTINGS_PAGES.filter((each) => mayOpenSetting(mayCall, each.tab)).map((each) => ({
      key: `settings ${each.tab}`,
      name: SETTINGS_PAGE_NAMES[each.tab],
      label: words.setting(SETTINGS_PAGE_NAMES[each.tab]),
      onChoose: open(settingsPath(each.tab)),
    })),
  ].filter((page) => asked !== "" && page.name.toLowerCase().includes(asked));
  const groups = [
    ...LISTS.map((list) => ({
      key: list,
      name: words[list],
      results: people.filter((each) => each.list === list).map(({ list: _, ...result }) => result),
    })),
    { key: "technicians", name: words.technicians, results: technicians },
    { key: "pages", name: words.pages, results: pages },
  ];
  return { groups, state };
}
