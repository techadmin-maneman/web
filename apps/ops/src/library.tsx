// The library's page in this surface's own look (packages/ui/shown/LibraryPage.tsx), the entry of ../_kit.html. The
// surface's stylesheet comes last, as in ./main.tsx.

import { ActionTips } from "@maneman/ui/ActionTips";
import { IconActions } from "@maneman/ui/icon-actions";
import { LibraryPage } from "@maneman/ui/shown";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyTheme, keptTheme } from "./lib/theme.ts";
import "./styles/global.css";

applyTheme(keptTheme());

const root = document.getElementById("root");
if (root === null) throw new Error("_kit.html has no #root");
createRoot(root).render(
  <StrictMode>
    <IconActions.Provider value>
      <LibraryPage look="ops" />
      <ActionTips />
    </IconActions.Provider>
  </StrictMode>,
);
