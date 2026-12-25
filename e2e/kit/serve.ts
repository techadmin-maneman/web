// Serves the four local builds for the library page's pictures (playwright.kit.config.ts), and stops when they are taken.

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { serveDirectory } from "../../scripts/lib/static-server.ts";
import { KIT_SERVERS } from "./looks.ts";

export default async function serve(): Promise<() => void> {
  const missing = KIT_SERVERS.filter(({ root }) => !existsSync(resolve(root))).map(({ root }) => root);
  if (missing.length > 0) throw new Error(`build these for local first: ${missing.join(", ")}`);
  const servers = await Promise.all(
    KIT_SERVERS.map(({ root, port, spa }) => serveDirectory(resolve(root), port, undefined, { spa })),
  );
  return () => {
    for (const server of servers) server.close();
  };
}
