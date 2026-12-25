// Go to anything from anywhere (ADR 0225): the header's search at a desk, which "/" takes the keyboard to from anywhere
// but a box, and on a phone a sheet the search button opens. It finds clients by part of a name or four digits of a
// number, technicians by name, then the pages the person may open, Settings' among them; before anything is typed,
// the clients opened this session. Enter goes to the result moved to, or the first.

import { VERBS } from "@maneman/brand/action-icons";
import { Drawer } from "@maneman/ui/Drawer";
import { IconButton } from "@maneman/ui/IconButton";
import { go, usePath } from "@maneman/ui/router";
import { SearchMenu, type SearchGroup, type SearchState } from "@maneman/ui/SearchMenu";
import { hasName } from "@rules/lib/person-name.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { shell } from "../content.ts";
import { useAccess, useMayCall } from "../lib/access.ts";
import { recentClients } from "../lib/client-search.ts";
import { useClientsFound } from "../lib/clients-found.ts";
import { phoneWords } from "../lib/phone.ts";
import { calledOf } from "../lib/called.ts";
import {
  personPath,
  mayOpen,
  mayOpenSetting,
  SECTION_NAMES,
  SECTIONS,
  settingsPath,
  SETTINGS_PAGE_NAMES,
  SETTINGS_PAGES,
  technicianPath,
} from "../route.ts";
import styles from "./search.module.css";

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
function useResults(text: string, onGo: () => void): { readonly groups: SearchGroup[]; readonly state: SearchState } {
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

/** Whether the keyboard is in a box, where "/" is a character typed rather than the way to the search. */
const inABox = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

/** "/" from anywhere but a box goes to the search, whichever the window draws: the header's box, or its button's sheet. */
function useSlash(go: () => void) {
  useEffect(() => {
    const takes = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || inABox(event.target)) return;
      event.preventDefault();
      go();
    };
    window.addEventListener("keydown", takes);
    return () => {
      window.removeEventListener("keydown", takes);
    };
  }, [go]);
}

/** The header's search, which "/" takes the keyboard to from anywhere but a box. */
export function HeaderSearch({ className }: { readonly className?: string }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const { groups, state } = useResults(text, () => {
    setText("");
    box.current?.blur();
  });
  useSlash(
    useCallback(() => {
      box.current?.focus();
    }, []),
  );
  return (
    <SearchMenu
      className={className}
      label={words.label}
      value={text}
      onChange={setText}
      groups={groups}
      none={words.none}
      state={state}
      keyHint={shell.searchKey}
      inputRef={box}
    />
  );
}

/** On a phone, the search as a sheet of its own, the results beneath the box. */
function SearchSheet({ onClose }: { readonly onClose: () => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const { groups, state } = useResults(text, onClose);
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <Drawer tall titleId="search-sheet" title={shell.search} onClose={onClose}>
      <SearchMenu
        className={styles.sheet}
        label={words.label}
        value={text}
        onChange={setText}
        groups={groups}
        none={words.none}
        state={state}
        inputRef={box}
        open
      />
    </Drawer>
  );
}

/**
 * The phone's search button, and the sheet it opens, which closes as a result's page opens. On a page's head it is the
 * field the phone's frames draw, a white square with a control's edge; in the bar of a narrow window, its icon alone.
 */
export function PhoneSearch({ edged = false }: { readonly edged?: boolean }) {
  const [open, setOpen] = useState(false);
  const path = usePath();
  useEffect(() => {
    setOpen(false);
  }, [path]);
  useSlash(
    useCallback(() => {
      setOpen(true);
    }, []),
  );
  return (
    <>
      <IconButton
        d={VERBS.search}
        edged={edged}
        className={edged ? styles.field : undefined}
        label={shell.search}
        onClick={() => {
          setOpen(true);
        }}
      />
      {open && (
        <SearchSheet
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
