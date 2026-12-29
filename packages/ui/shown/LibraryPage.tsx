// The library's page, at /_kit on a local build of the site, both apps and the console: every shared part in each of its
// states, in that surface's own look, for the pictures a pull request is compared with (playwright.kit.config.ts) and
// for anyone building a screen to look up. No other build carries it, and it asks the API nothing.
// `?group=` shows one group, `?open=` one thing that opens, and `?theme=dark` the console in the dark.

import { startFrom } from "@maneman/web-kit/clock";
import { useEffect, useRef, useState } from "react";
import { classes } from "../classes.ts";
import { TextLink } from "../TextLink.tsx";
import { typeLook } from "../type.ts";
import { boxes } from "./boxes.tsx";
import { buttons } from "./buttons.tsx";
import { days } from "./days.tsx";
import { facts } from "./facts.tsx";
import styles from "./library-page.module.css";
import { lists, tables } from "./lists.tsx";
import { marks } from "./marks.tsx";
import { messages } from "./messages.tsx";
import { choices } from "./one-of-few.tsx";
import { page } from "./page.tsx";
import { pictures } from "./pictures.tsx";
import type { Ground, Sample } from "./sample.tsx";
import { sheets } from "./sheets.tsx";
import { ticks } from "./ticks.tsx";
import { GROUPS, LIBRARY, type GroupName } from "./words.ts";

/** The surface the page is drawn on, whose own stylesheet gives the parts their look. */
export type Look = "site" | "app" | "tech" | "ops";

const SAMPLES: Readonly<Record<GroupName, readonly Sample[]>> = {
  buttons,
  sheets,
  boxes,
  ticks,
  days,
  choices,
  messages,
  lists,
  tables,
  facts,
  page,
  marks,
  pictures,
};

/** The groups in the order the page lists them. */
export const LIBRARY_GROUPS = Object.keys(GROUPS) as readonly GroupName[];

/** Every sample on the page, in its order. */
export const LIBRARY_SAMPLES: readonly Sample[] = LIBRARY_GROUPS.flatMap((group) => SAMPLES[group]);

/** The moment every sample is drawn at, 10:00 am in India on 23 December 2026. */
const DRAWN_AT = Date.parse("2026-12-23T10:00:00+05:30");

/** A sample on one ground. */
function On({ ground, sample }: { ground: Ground; sample: Sample }) {
  return (
    <div
      className={classes(ground === "card" && styles.card, ground === "ink" && styles.ink)}
      data-ground={ground === "page" ? undefined : ground}
    >
      {sample.draw(ground)}
    </div>
  );
}

function Shown({ sample }: { sample: Sample }) {
  return (
    <div className={styles.sample} data-state={sample.state}>
      <p className={typeLook("caption", styles.state)}>{sample.state}</p>
      {sample.opens === undefined ? (
        (sample.grounds ?? ["page"]).map((ground) => <On key={ground} ground={ground} sample={sample} />)
      ) : (
        <TextLink href={`?open=${sample.opens}`} data-opens={sample.opens}>
          {LIBRARY.open}
        </TextLink>
      )}
    </div>
  );
}

/** A group's parts, each with its states beneath its name. */
function Group({ name, look }: { name: GroupName; look: Look }) {
  const samples = SAMPLES[name].filter(({ inApps }) => look !== "site" || inApps !== true);
  const parts = [...new Set(samples.map(({ part }) => part))];
  return (
    <section className={styles.group} data-group={name} aria-labelledby={`library-${name}`}>
      <h2 className={typeLook("section", styles.head)} id={`library-${name}`}>
        {GROUPS[name]}
      </h2>
      {parts.map((part) => (
        <div className={styles.part} key={part} data-part={part}>
          <h3 className={typeLook("card", styles.name)}>{part}</h3>
          <div className={styles.samples}>
            {samples
              .filter((sample) => sample.part === part)
              .map((sample) => (
                <Shown key={sample.state} sample={sample} />
              ))}
          </div>
        </div>
      ))}
    </section>
  );
}

const REFUSED_FORM = '[data-part="AddForm"] [role="alert"]';

const isGroup = (name: string | null): name is GroupName => name !== null && Object.hasOwn(GROUPS, name);

/** What the address asks for, as it was first opened on the site, which drops from it the words it does not know. */
const askedFor = () => new URLSearchParams(document.documentElement.dataset.asked ?? window.location.search);

/**
 * Puts the page back at its top, and once more when the last thing to scroll it has: the form that is sent as it is
 * drawn, and refused a moment later. Returns the way to stop.
 */
function keepAtTop(frame: HTMLElement | null): () => void {
  const toTop = () => {
    for (let box = frame; box !== null; box = box.parentElement) box.scrollTop = 0;
  };
  const stop = () => {
    document.removeEventListener("scroll", moved, { capture: true });
  };
  const moved = () => {
    toTop();
    if (frame?.querySelector(REFUSED_FORM) !== null) stop();
  };
  toTop();
  if (frame?.querySelector('[data-part="AddForm"]') !== null) {
    // Caught on its way down: the technician app scrolls in a frame, not the window.
    document.addEventListener("scroll", moved, { capture: true });
  }
  return stop;
}

/**
 * Whether the surface's own letters have come, or cannot. A part that measures its words, as a tip does to stand over the
 * middle of its button, measures them once.
 */
function useLetters(): boolean {
  const [come, setCome] = useState(false);
  useEffect(() => {
    void Promise.allSettled([...document.fonts].map((font) => font.load())).then(() => {
      setCome(true);
    });
  }, []);
  return come;
}

/** The page, drawn once its letters have come. */
export function LibraryPage({ look }: { readonly look: Look }) {
  return useLetters() ? <Page look={look} /> : null;
}

function Page({ look }: { readonly look: Look }) {
  // Before any part reads it, on every draw: a part counts from the moment the page is fixed at.
  startFrom(DRAWN_AT - Date.now());
  const asked = askedFor();
  if (look === "ops" && asked.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  const open = LIBRARY_SAMPLES.find(({ opens }) => opens !== undefined && opens === asked.get("open"));
  const group = asked.get("group");
  const frame = useRef<HTMLElement & HTMLDivElement>(null);
  // Read from its top: a refusal scrolls itself into view as it is drawn, and a check takes the keyboard.
  useEffect(() => {
    const at = document.activeElement;
    if (at instanceof HTMLElement && at.closest('[data-part="CheckPanel"]') !== null) at.blur();
    return keepAtTop(frame.current);
  }, []);
  // The site's layout has the page's main already.
  const Frame = look === "site" ? "div" : "main";
  return (
    <Frame ref={frame} className={styles.page} data-look={look === "tech" ? "light" : undefined} data-library={look}>
      <h1 className={typeLook("page", styles.head)}>{LIBRARY.title}</h1>
      {open !== undefined ? (
        // In a plain box, as each sample stands beneath its name: the page's own columns would stretch it.
        <div>{open.draw("page")}</div>
      ) : (
        (isGroup(group) ? [group] : LIBRARY_GROUPS).map((name) => <Group key={name} name={name} look={look} />)
      )}
    </Frame>
  );
}
