// The building search on an address form, the client app's and the console's (docs/decisions/0054-address-capture.md).
//
// One session token covers every keystroke and the save that follows: Google bills autocomplete per session where a
// token groups it and per request where it does not, so the caller makes the token once and its `search` sends it.
//
// A combobox, not a listbox with a text field beside it: the input keeps the label and the focus throughout, and the
// list is described to assistive technology through aria-activedescendant. Nothing here is required: an address can
// always be typed into the fields below it.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { GLYPHS } from "@maneman/brand/icons";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { Field, TextInput } from "./Field.tsx";
import { describedBy } from "./field-frame.tsx";
import { Icon } from "./Icon.tsx";
import { Spinner } from "./Spinner.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./address-search.module.css";

/** Waited out before asking Google, so a typed word is one session, not eight. */
const TYPING_PAUSE_MS = 300;
/** Below this, a search returns the whole city and costs a request to say so. */
const SHORTEST_QUERY = 3;

export interface AddressSuggestion {
  readonly place_id: string;
  /** The building, as the client will recognise it. */
  readonly primary: string;
  /** Where it is, beneath the name. */
  readonly secondary: string;
}

/** What the search answered: the suggestions, or nothing, when Google is down, refused or over a ceiling. */
export type SearchAnswer =
  { readonly ok: true; readonly suggestions: readonly AddressSuggestion[] } | { readonly ok: false };

export interface AddressSearchWords {
  readonly label: string;
  /** The line beneath the field; null to show a line only when the search is unavailable. */
  readonly hint: ReactNode;
  readonly unavailable: string;
  /** Google's name against suggestions shown without a Google map, which their terms require. */
  readonly attribution: string;
  readonly found: (count: number) => string;
}

type Left = Readonly<{ currentTarget: HTMLInputElement }>;

/**
 * The box left, as a phone's keyboard put away leaves it too, and come back to: its list as it was, or the search it was
 * left in the middle of. A form sent from the box, by `close`, leaves nothing to come back to, nor does one filled again
 * since.
 */
function useLeaving(search: {
  readonly shown: boolean;
  readonly pending: RefObject<string>;
  readonly ask: (query: string) => void;
  readonly setOpen: (open: boolean) => void;
  readonly close: () => void;
}) {
  const left = useRef<{ readonly shown: boolean; readonly query: string; readonly held: string } | null>(null);
  return {
    onBlur: (event: Left) => {
      left.current = { shown: search.shown, query: search.pending.current, held: event.currentTarget.value };
      search.close();
    },
    onFocus: (event: Left) => {
      const was = left.current;
      left.current = null;
      if (was?.held !== event.currentTarget.value) return;
      if (was.query !== "") search.ask(was.query);
      else if (was.shown) search.setOpen(true);
    },
    close: () => {
      left.current = null;
      search.close();
    },
  };
}

/**
 * The search's state and what each keystroke, answer and choice does to it. Its own box's, and /book's pincode box's,
 * which suggests the served neighbourhoods a typed name matches (docs/decisions/0347-a-pincodes-neighbourhoods.md).
 */
export function useSuggestions(
  search: (query: string) => Promise<SearchAnswer>,
  onChoose: (chosen: AddressSuggestion) => void,
) {
  const [suggestions, setSuggestions] = useState<readonly AddressSuggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "searching" | "unavailable">("idle");
  // What the last answer was for, so a slow reply cannot overwrite a newer one.
  const asked = useRef("");
  const typingPause = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Typed, and not answered yet.
  const pending = useRef("");

  useEffect(() => {
    return () => {
      clearTimeout(typingPause.current);
    };
  }, []);

  const ask = (query: string) => {
    asked.current = query;
    pending.current = query;
    setState("searching");
    void search(query).then((answer) => {
      if (asked.current !== query) return;
      pending.current = "";
      setSuggestions(answer.ok ? answer.suggestions : []);
      setState(answer.ok ? "idle" : "unavailable");
      setOpen(answer.ok);
      setActive(-1);
    });
  };

  // Only typing searches: a building chosen from the list is not looked up again.
  const searchAfterTyping = (typed: string) => {
    clearTimeout(typingPause.current);
    const query = typed.trim();
    pending.current = query.length < SHORTEST_QUERY ? "" : query;
    if (query.length < SHORTEST_QUERY) {
      asked.current = "";
      setSuggestions([]);
      setState("idle");
      return;
    }
    typingPause.current = setTimeout(() => {
      ask(query);
    }, TYPING_PAUSE_MS);
  };

  const shown = open && suggestions.length > 0;

  /** The list put away, as Escape does or its box's form sent; an answer still to come does not open it again. */
  const close = () => {
    clearTimeout(typingPause.current);
    asked.current = "";
    pending.current = "";
    setState((was) => (was === "searching" ? "idle" : was));
    setOpen(false);
    setActive(-1);
  };

  const choose = (index: number) => {
    const picked = suggestions[index];
    if (picked === undefined) return;
    onChoose(picked);
    setSuggestions([]);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!shown) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((was) => (was + step + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" && active >= 0) {
      // Only when an option is highlighted; otherwise Enter submits the form.
      event.preventDefault();
      choose(active);
    }
  };

  useListEscape(shown, close);
  const leaving = useLeaving({ shown, pending, ask, setOpen, close });
  return { suggestions, active, state, shown, searchAfterTyping, choose, onKeyDown, ...leaving };
}

/**
 * Escape puts away the list alone: what the box stands in, a drawer or a sheet, stays open. Heard on its way down, as a
 * sheet lets none out to the page, where React would hear it.
 */
function useListEscape(shown: boolean, close: () => void): void {
  // Its latest, as the site's Preact has no useEffectEvent.
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!shown) return undefined;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
    };
  }, [shown]);
}

/**
 * The suggestions beneath a combobox's box, a name over where it is each, on a panel over what follows, so nothing is
 * pushed down; the box keeps the focus.
 */
export function SuggestionList(props: {
  readonly listId: string;
  /** Each option's id is this and its place, which the box's aria-activedescendant names. */
  readonly optionId: string;
  readonly label: string;
  readonly suggestions: readonly AddressSuggestion[];
  readonly active: number;
  readonly onChoose: (index: number) => void;
  /** Whose suggestions they are, under them. */
  readonly foot?: ReactNode;
}) {
  return (
    // Each suggestion names where the person lives: never in a recording.
    <div className={classes(styles.panel, NOT_RECORDED)}>
      <ul className={styles.suggestions} id={props.listId} role="listbox" aria-label={props.label}>
        {props.suggestions.map((suggestion, index) => (
          <li
            key={suggestion.place_id}
            id={`${props.optionId}-${String(index)}`}
            className={classes(styles.suggestion, index === props.active && styles.active)}
            role="option"
            aria-selected={index === props.active}
            // A listbox option is not a button; the input keeps the focus.
            onMouseDown={(event) => {
              event.preventDefault();
              props.onChoose(index);
            }}
          >
            <Icon className={styles.pin} d={GLYPHS.pin} size="md" />
            <span className={styles.words}>
              <span className={typeLook("secondary", styles.name)}>{suggestion.primary}</span>
              <span className={typeLook("caption", styles.where)}>{suggestion.secondary}</span>
            </span>
          </li>
        ))}
      </ul>
      {props.foot}
    </div>
  );
}

export function AddressSearch(props: {
  /** The building in the draft, whether chosen or typed over. */
  readonly value: string;
  readonly search: (query: string) => Promise<SearchAnswer>;
  /** Typing after a choice abandons it: the building is then whatever was typed, with no pin. */
  readonly onType: (typed: string) => void;
  readonly onChoose: (chosen: AddressSuggestion) => void;
  readonly words: AddressSearchWords;
  /** The search's place in its form. */
  readonly className?: string | undefined;
  /** Why its form refused the building, beneath it; none while nothing is wrong. */
  readonly error?: string | null;
  /** The ids of what else says something of the box, as a row that says why it was refused beneath itself. */
  readonly describedBy?: string | undefined;
}) {
  const { words } = props;
  const listId = useId();
  const optionId = useId();
  const { suggestions, active, state, shown, searchAfterTyping, choose, onKeyDown, onBlur, onFocus } = useSuggestions(
    props.search,
    props.onChoose,
  );
  const hint = state === "unavailable" ? words.unavailable : words.hint;

  return (
    <div className={props.className}>
      <Field label={words.label} hint={hint ?? undefined} error={props.error ?? null}>
        {(control) => (
          <div className={styles.search}>
            <TextInput
              {...control}
              aria-describedby={describedBy(control["aria-describedby"] ?? null, props.describedBy ?? null)}
              role="combobox"
              autoComplete="off"
              className={styles.input}
              aria-expanded={shown}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={shown && active >= 0 ? `${optionId}-${String(active)}` : undefined}
              value={props.value}
              onKeyDown={onKeyDown}
              onBlur={onBlur}
              onFocus={onFocus}
              onChange={(event) => {
                props.onType(event.target.value);
                searchAfterTyping(event.target.value);
              }}
            />
            {state === "searching" && <Spinner size="sm" className={styles.looking} />}
            {shown && (
              <SuggestionList
                listId={listId}
                optionId={optionId}
                label={words.label}
                suggestions={suggestions}
                active={active}
                onChoose={choose}
                foot={<p className={typeLook("caption", styles.attribution)}>{words.attribution}</p>}
              />
            )}
          </div>
        )}
      </Field>
      <VisuallyHidden as="p" role="status">
        {state === "searching" || !shown ? "" : words.found(suggestions.length)}
      </VisuallyHidden>
    </div>
  );
}
