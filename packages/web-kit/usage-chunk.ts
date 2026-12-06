// The chunks PostHog arrives in (usage.ts), by name, and the most each may weigh gzipped: its size when measured, plus a
// tenth, so an update that grows it fails the check (docs/posthog/SPIKE.md). Neither counts toward a page's first
// load, as each is fetched once the page has settled, and the app's service worker keeps neither.

export const USAGE_CHUNKS = [
  { name: "usage-library", budgetBytes: 78 * 1024 },
  { name: "usage-recorder", budgetBytes: 81 * 1024 },
] as const;

export type UsageChunk = (typeof USAGE_CHUNKS)[number];

/** A built file's chunk: Vite names it `usage-library-<hash>.js` in the apps and `usage-library.<hash>.js` on the site. */
const CHUNK_FILE = /(?:^|[/\\])(usage-library|usage-recorder)[.-][^/\\]*\.js$/;

export function usageChunkOf(file: string): UsageChunk | null {
  const name = CHUNK_FILE.exec(file)?.[1];
  return USAGE_CHUNKS.find((chunk) => chunk.name === name) ?? null;
}
