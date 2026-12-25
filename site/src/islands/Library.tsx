// The library's page as an island (../routes/library.astro). It draws once it is awake, as its samples read the address;
// drawn by the browser alone, as client:only does it, the site's Trusted Types would refuse it
// (docs/decisions/0206-trusted-types-and-a-nonce-per-page.md).

import "./refs-as-props.ts";
import { LibraryPage } from "@maneman/ui/shown";
import { useEffect, useState } from "react";

export default function Library() {
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    setAwake(true);
  }, []);
  return awake ? <LibraryPage look="site" /> : null;
}
