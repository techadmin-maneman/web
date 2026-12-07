// client:drawn, which wakes an island once the page has painted and the island's own pictures are drawn: its scripts
// then never queue ahead of them, as client:idle's and client:media's do. Given a media query, as client:media is, it
// waits for that to match first. astro.config.ts adds it to Astro's own.

import type { ClientDirective } from "astro";

/** The longest a picture is waited for, and how long the frame it is drawn in takes to show. */
const LONGEST_MS = 3000;
const FRAME_MS = 100;

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });

async function wake(load: Parameters<ClientDirective>[0], island: HTMLElement): Promise<void> {
  // A picture further down loads only when it is scrolled to, so it is not waited for.
  const pictures = [...island.querySelectorAll<HTMLImageElement>('img:not([loading="lazy"])')];
  const drawn = pictures.map((picture) => picture.decode().catch(() => undefined));
  await Promise.race([Promise.all([nextFrame(), ...drawn]), wait(LONGEST_MS)]);
  await wait(FRAME_MS);
  const hydrate = await load();
  await hydrate();
}

const drawn: ClientDirective = (load, { value }, island) => {
  const media = typeof value === "string" ? matchMedia(value) : null;
  const start = () => void wake(load, island);
  if (media === null || media.matches) start();
  else media.addEventListener("change", start, { once: true });
};

export default drawn;

declare module "astro" {
  interface AstroClientDirectives {
    /** A media query to wait for, or true for none. */
    "client:drawn"?: boolean | string;
  }
}
