// Inventory › Kit templates (docs/decisions/0378-tools-and-kits.md): what fills a technician's kit in one go, such as
// one for each clipper. A row opens to what is in it; its buttons issue it, copy it and change it.

import { isFocusFree } from "@maneman/ui/arrival";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Drawer } from "@maneman/ui/Drawer";
import { Panel } from "@maneman/ui/Panel";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { Toast } from "@maneman/ui/Toast";
import form from "@maneman/ui/forms.module.css";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { kits as copy } from "../content/kits.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { useSaid } from "../lib/said.ts";
import { IssueKit } from "./IssueKit.tsx";
import { kitsApi, type Kits } from "./kits-api.ts";
import { TemplateForm } from "./TemplateForm.tsx";
import { TemplateTable, type Opened } from "./TemplateTable.tsx";

const words = copy.templates;

const ISSUE = "POST /api/technicians/{id}/kit/deliveries";

/** What the caller may do with a template; a kit is issued only while a technician has none. */
function actsOf(mayCall: ReturnType<typeof useAccess>["mayCall"], kits: Kits): readonly Opened["what"][] {
  return [
    ...(mayCall(ISSUE) && kits.joiners.length > 0 ? (["issue"] as const) : []),
    ...(mayCall("POST /api/kit-templates") ? (["copy"] as const) : []),
    ...(mayCall("PATCH /api/kit-templates/{id}") ? (["change"] as const) : []),
  ];
}

/** The drawer a row's button opens. */
function OpenedDrawer(props: {
  kits: Kits;
  opened: Opened;
  mayDelete: boolean;
  /** What a write makes of the templates, and what to say of it. */
  onSaved: (kits: Kits | ((now: Kits) => Kits), said: string) => void;
  onDeleted: (id: string) => void;
  onIssued: (said: string) => void;
  onClose: () => void;
}) {
  const { kits, opened, onClose } = props;
  const { what, template } = opened;
  if (what === "issue") {
    return (
      <Drawer title={copy.issue.title} onClose={onClose}>
        <IssueKit template={template.id} onIssued={props.onIssued} onCancel={onClose} />
      </Drawer>
    );
  }
  const copying = what === "copy";
  return (
    <Drawer title={copying ? words.add : template.name} onClose={onClose}>
      <TemplateForm
        kits={kits}
        from={template}
        send={(next) => (copying ? kitsApi.addTemplate(next) : kitsApi.changeTemplate(template.id, next))}
        onSaved={(next) => {
          props.onSaved(next, copying ? words.added : words.saved);
        }}
        onCancel={onClose}
      />
      {!copying && props.mayDelete && (
        <div className={form.recordFoot}>
          <DeleteAction
            act="kit-template.delete"
            name={template.name}
            send={() => kitsApi.deleteTemplate(template.id)}
            refusal={(code) => errorText(words.errors, { code })}
            onDeleted={() => {
              props.onSaved(
                (now) => ({ ...now, templates: now.templates.filter((each) => each.id !== template.id) }),
                words.deleted,
              );
              props.onDeleted(template.id);
            }}
          />
        </div>
      )}
    </Drawer>
  );
}

/** Add a template, the page's action: it waits for an item to put in one. */
function AddAction({ kits, onAdded }: { kits: Kits; onAdded: (kits: Kits) => void }) {
  return (
    <PageActions>
      <DrawerButton
        variant="primary"
        label={words.add}
        waitsFor={kits.items.some((item) => item.offered) ? null : words.noItems}
      >
        {(close) => (
          <TemplateForm
            kits={kits}
            from={null}
            send={kitsApi.addTemplate}
            onSaved={(next) => {
              onAdded(next);
              close();
            }}
            onCancel={close}
          />
        )}
      </DrawerButton>
    </PageActions>
  );
}

/** Where the keyboard goes once a row, or its Issue button, has gone: the list's title. */
function useTitleAfter(waiting: number) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [issued, setIssued] = useState(false);
  // The templates are read again once the drawer has closed: with nobody left to issue to, Issue goes only then.
  const noneLeft = issued && waiting === 0;
  useEffect(() => {
    if (noneLeft && isFocusFree()) heading.current?.focus();
  }, [noneLeft]);
  const onDeleted = useHeadingAfter(heading);
  const onIssued = () => {
    setIssued(true);
  };
  return { heading, onDeleted, onIssued };
}

export function KitTemplatesScreen() {
  const [loaded, retry, setKits] = useLoad(kitsApi.templates);
  const kits = valueOfLoad(loaded);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [said, say] = useSaid();
  const access = useAccess();
  const waiting = kits?.joiners.length ?? 0;
  const { heading, onDeleted, onIssued } = useTitleAfter(waiting);
  // Said only where there is a template to issue.
  const issuable = waiting > 0 && kits?.templates.length !== 0;
  useHeaderSub(issuable ? words.toIssue(waiting) : undefined);
  const mayAdd = access.mayCall("POST /api/kit-templates");
  if (kits === null) {
    return (
      <Panel titleId="kit-templates" title={words.title} headingRef={heading}>
        <WaitingAction loaded={loaded} label={words.add} may={mayAdd} />
        {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={retry} />}
      </Panel>
    );
  }
  const saved = (next: Kits | ((now: Kits) => Kits), what: string) => {
    setKits(next);
    say(what);
    setOpened(null);
  };
  return (
    <div className={form.screen}>
      {mayAdd && (
        <AddAction
          kits={kits}
          onAdded={(next) => {
            saved(next, words.added);
          }}
        />
      )}
      <Panel titleId="kit-templates" title={words.title} headingRef={heading}>
        {kits.templates.length === 0 ? (
          <EmptyState look="panel" line={words.none} />
        ) : (
          <TemplateTable
            kits={kits}
            acts={actsOf(access.mayCall, kits)}
            onOpen={(next) => {
              say(null);
              setOpened(next);
            }}
          />
        )}
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {opened !== null && (
          <OpenedDrawer
            kits={kits}
            opened={opened}
            mayDelete={access.mayCall("DELETE /api/kit-templates/{id}")}
            onSaved={saved}
            onDeleted={onDeleted}
            onIssued={(what) => {
              onIssued();
              say(what);
              setOpened(null);
            }}
            onClose={() => {
              setOpened(null);
            }}
          />
        )}
      </Panel>
    </div>
  );
}
