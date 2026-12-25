// The library's page as an island (../routes/library.astro), drawn in the browser alone: its samples read the address.

import "./refs-as-props.ts";
import { LibraryPage } from "@maneman/ui/shown";

export default function Library() {
  return <LibraryPage look="site" />;
}
