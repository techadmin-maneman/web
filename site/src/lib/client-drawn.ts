// client:drawn, which wakes an island once its own pictures are drawn: its scripts then never queue ahead of them, as
// client:idle's do where the browser is idle before its first paint. astro.config.ts adds it to Astro's own.

import type { ClientDirective } from "astro";

/** The longest a picture is waited for, and how long the frame it is drawn in takes to show. */
const LONGEST_MS = 3000;
const FRAME_MS = 100;

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

async function wake(load: Parameters<ClientDirective>[0], island: HTMLElement): Promise<void> {
  const pictures = [...island.querySelectorAll("img")].map((picture) => picture.decode().catch(() => undefined));
  await Promise.race([Promise.all(pictures), wait(LONGEST_MS)]);
  await wait(FRAME_MS);
  const hydrate = await load();
  await hydrate();
}

const drawn: ClientDirective = (load, _options, island) => {
  void wake(load, island);
};

export default drawn;

declare module "astro" {
  interface AstroClientDirectives {
    "client:drawn"?: boolean;
  }
}
