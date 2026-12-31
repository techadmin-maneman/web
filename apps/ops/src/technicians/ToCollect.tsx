// What a technician switched off still has of ours: the tools to collect, named before they are switched off and listed
// on their page after, over what they did not receive.

import { Toast } from "@maneman/ui/Toast";
import { WholeWords } from "@maneman/ui/WholeWords";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useCallback, useRef } from "react";
import type { TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { kits } from "../content/kits.ts";
import { kitsApi, type TechnicianItems } from "../kit-templates/index.ts";
import { useAccess } from "../lib/access.ts";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { useSaid } from "../lib/said.ts";
import { TheirTools } from "./KitPanels.tsx";
import { NotReceived } from "./NotReceived.tsx";
import styles from "./technicians.module.css";

/** Their tools but what they did not receive, which is settled as that. */
const toolsOf = (kit: TechnicianItems) => kit.tools.filter((tool) => tool.status !== "not_received");

const useKit = (id: string) => useLoad(useCallback(() => kitsApi.technician(id), [id]));

function Naming({ technicianId }: { readonly technicianId: string }) {
  const [loaded] = useKit(technicianId);
  if (loaded.state !== "loaded" || toolsOf(loaded.value).length === 0) return null;
  const names = toolsOf(loaded.value).map((tool) => kits.tab.labelled(tool.name, tool.label));
  return (
    <p className={typeLook("secondary", styles.warning)}>
      <WholeWords text={technicians.switchOff.collect(names)} />
    </p>
  );
}

/** The tools to collect, in a line, for those who may see them. */
export function CollectLine({ technicianId }: { readonly technicianId: string }) {
  return useAccess().mayCall("GET /api/technicians/{id}/kit") ? <Naming technicianId={technicianId} /> : null;
}

function Panels({ technician }: { readonly technician: TechnicianSummary }) {
  const [loaded, , setKit] = useKit(technician.id);
  const kit = valueOfLoad(loaded);
  const [said, say] = useSaid();
  const heading = useRef<HTMLHeadingElement>(null);
  const toTools = useHeadingAfter(heading);
  if (kit === null) return null;
  const tools = toolsOf(kit);
  return (
    <div className={form.screen}>
      {kit.not_received.length > 0 && (
        <NotReceived
          technician={technician}
          items={kit.not_received}
          onKit={(next, words) => {
            setKit(next);
            say(words);
          }}
          onEmptied={toTools}
        />
      )}
      {tools.length > 0 && <TheirTools title={technicians.switchOff.tools} tools={tools} heading={heading} />}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </div>
  );
}

/** On the page of one switched off. */
export function ToCollect({ technician }: { readonly technician: TechnicianSummary }) {
  return useAccess().mayCall("GET /api/technicians/{id}/kit") ? <Panels technician={technician} /> : null;
}
