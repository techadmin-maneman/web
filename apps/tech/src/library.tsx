// The library's page in this surface's own look (packages/ui/shown/LibraryPage.tsx), the entry of ../_kit.html. The
// surface's stylesheet comes last, as in ./main.tsx.

import { ActionTips } from "@maneman/ui/ActionTips";
import { LibraryPage } from "@maneman/ui/shown";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { keptLanguage } from "./lang/kept.ts";
import "./styles/global.css";

keptLanguage();

const root = document.getElementById("root");
if (root === null) throw new Error("_kit.html has no #root");
createRoot(root).render(
  <StrictMode>
    <LibraryPage look="tech" />
    <ActionTips held={false} />
  </StrictMode>,
);
