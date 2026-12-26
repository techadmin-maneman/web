// The library's own drawer opened over a call, so what the call could not answer is added while it is read. A file the
// library has already is opened in the library.

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { go } from "@maneman/ui/router";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { calls } from "../content/calls.ts";
import { AddFile, libraryApi } from "../library/index.ts";
import { settingsPath } from "../route.ts";

export function AddToLibrary({ onAdded, onClose }: { readonly onAdded: () => void; readonly onClose: () => void }) {
  const [loaded, retry] = useLoad(libraryApi.items);
  if (loaded.state !== "loaded") {
    return (
      <FormDrawer title={calls.page.library} onClose={onClose}>
        {loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      </FormDrawer>
    );
  }
  return (
    <AddFile
      list={loaded.value}
      onAdded={() => {
        onAdded();
        onClose();
      }}
      onClose={onClose}
      onOpen={() => {
        go(settingsPath("library"));
      }}
    />
  );
}
