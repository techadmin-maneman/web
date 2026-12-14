// Inventory › Kit templates (docs/decisions/0378-tools-and-kits.md): what fills a technician's kit in one go, such as
// one for each clipper. A row opens it to change; its actions issue it and copy it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import {
  ChosenActions,
  ChooseHead,
  ChooseRow,
  deletingChosen,
  useChoosing,
  type ChosenAction,
} from "@maneman/ui/ChosenActions";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ViewRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { ReadRow } from "@maneman/ui/RecordRows";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { ACTIONS, FIGURE, RowActions, Table } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { WholeWords } from "@maneman/ui/WholeWords";
import form from "@maneman/ui/forms.module.css";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { amountOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { kits as copy } from "../content/kits.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { IssueKit } from "./IssueKit.tsx";
import { kitsApi, type Kits, type KitTemplate } from "./kits-api.ts";
import styles from "./kits.module.css";
import { costOf, countOf, itemOf, seesCosts } from "./stock-to-send.ts";
import { TemplateForm } from "./TemplateForm.tsx";

const words = copy.templates;
const columns = words.columns;

/** Whose kit it filled. */
const technicians = (template: KitTemplate): string => words.technicians(template.technicians.map((each) => each.name));

/** What a row opens: the template to change, to copy, or to issue. */
type Opened = { readonly what: "change" | "copy" | "issue"; readonly template: KitTemplate };

interface TableProps {
  readonly kits: Kits;
  readonly mayCopy: boolean;
  readonly mayIssue: boolean;
  readonly mayDelete: boolean;
  readonly onOpen: (opened: Opened) => void;
  /** Those chosen that are deleted now. */
  readonly onDeleted: (ids: ReadonlySet<string>) => void;
}

function RowButtons({
  template,
  mayCopy,
  mayIssue,
  onOpen,
}: Pick<TableProps, "mayCopy" | "mayIssue" | "onOpen"> & { template: KitTemplate }) {
  return (
    <RowActions>
      {mayIssue && (
        <RowButton
          icon={ACTION_ICONS.send}
          onClick={() => {
            onOpen({ what: "issue", template });
          }}
        >
          {words.issue(template.name)}
        </RowButton>
      )}
      {mayCopy && (
        <RowButton
          icon={ACTION_ICONS.copy}
          onClick={() => {
            onOpen({ what: "copy", template });
          }}
        >
          {words.copy(template.name)}
        </RowButton>
      )}
    </RowActions>
  );
}

function columnsOf(kits: Kits, costs: boolean): readonly Column<KitTemplate>[] {
  const cost: Column<KitTemplate> = {
    label: columns.cost,
    sort: (each) => costOf(kits, each),
    figure: true,
    width: "count",
  };
  return [
    { label: columns.template, sort: (each) => each.name },
    { label: columns.tools, sort: (each) => countOf(kits, each, true), figure: true, width: "count" },
    { label: columns.consumables, sort: (each) => countOf(kits, each, false), figure: true, width: "count" },
    ...(costs ? [cost] : []),
    { label: columns.technicians, sort: technicians },
  ];
}

/** The templates on a phone, a row each. */
function TemplateRows(props: TableProps & { view: TableView<KitTemplate> }) {
  const { kits, view, onOpen } = props;
  const acts = props.mayCopy || props.mayIssue;
  return (
    <>
      <Narrowing view={view} label={words.title} />
      <ViewRows
        rows={view.shown}
        label={words.title}
        row={(template) => ({
          key: template.id,
          title: keptWhole(template.name),
          meta: words.meta(countOf(kits, template, true), countOf(kits, template, false), technicians(template)),
          end: seesCosts(kits) ? rupees(costOf(kits, template)) : undefined,
          endTone: "plain",
          label: words.open(template.name),
          action: acts ? <RowButtons {...props} template={template} /> : undefined,
          onClick: () => {
            onOpen({ what: "change", template });
          },
        })}
      />
    </>
  );
}

/** The templates chosen are deleted one by one, each the same change as its own drawer's. */
const deletingTemplates = (onDeleted: TableProps["onDeleted"]): ChosenAction<KitTemplate> => ({
  ...deletingChosen((template: KitTemplate) => template.name),
  reaches: () => true,
  send: (template) => kitsApi.deleteTemplate(template.id),
  refusal: (code) => errorText(words.errors, { code }),
  onDone: (templates) => {
    onDeleted(new Set(templates.map((template) => template.id)));
  },
});

/** A template's cells, its name the way it opens. */
function TemplateCells({ kits, template, onOpen }: Pick<TableProps, "kits" | "onOpen"> & { template: KitTemplate }) {
  return (
    <>
      <RowHead>
        <TextButton
          compact
          aria-label={words.open(template.name)}
          onClick={() => {
            onOpen({ what: "change", template });
          }}
        >
          <WholeWords text={keptWhole(template.name)} />
        </TextButton>
      </RowHead>
      <td className={FIGURE}>{countOf(kits, template, true)}</td>
      <td className={FIGURE}>{words.skus(countOf(kits, template, false))}</td>
      {seesCosts(kits) && <td className={FIGURE}>{rupees(costOf(kits, template))}</td>}
      <td>{template.technicians.length === 0 ? <NoValue /> : technicians(template)}</td>
    </>
  );
}

function TemplateTable(props: TableProps) {
  const { kits } = props;
  const phone = useIsPhone();
  const view = useTableView(kits.templates, columnsOf(kits, seesCosts(kits)));
  const actions = props.mayDelete && !phone ? [deletingTemplates(props.onDeleted)] : [];
  const choosing = useChoosing(view.shown, (template) => template.id, actions);
  const acts = props.mayCopy || props.mayIssue;
  const none = kits.templates.length === 0;
  if (phone && !none) return <TemplateRows {...props} view={view} />;
  return (
    <>
      <ChosenActions choosing={choosing} />
      {none ? (
        <EmptyState look="panel" line={words.none} />
      ) : (
        <Table className={styles.templates}>
          <thead>
            <tr>
              <ChooseHead choosing={choosing} />
              <SortHeads view={view} />
              {acts && (
                <th scope="col">
                  <VisuallyHidden>{columns.actions}</VisuallyHidden>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {view.shown.map((template) => (
              <tr key={template.id}>
                <ChooseRow choosing={choosing} row={template} name={template.name} />
                <TemplateCells kits={kits} template={template} onOpen={props.onOpen} />
                {acts && (
                  <td className={ACTIONS}>
                    <RowButtons {...props} template={template} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {!none && <TableEnd view={view} />}
    </>
  );
}

/** The drawer a row opens. */
function OpenedDrawer(props: {
  kits: Kits;
  opened: Opened;
  mayChange: boolean;
  /** What a write makes of the templates, and what to say of it. */
  onSaved: (kits: Kits | ((now: Kits) => Kits), said: string) => void;
  onIssued: (said: string) => void;
  onClose: () => void;
}) {
  const { kits, opened, onClose } = props;
  const { what, template } = opened;
  if (what === "issue") {
    return (
      <FormDrawer title={copy.issue.title} onClose={onClose}>
        <IssueKit template={template.id} onIssued={props.onIssued} onCancel={onClose} />
      </FormDrawer>
    );
  }
  if (!props.mayChange) {
    return (
      <FormDrawer title={template.name} onClose={onClose}>
        <div className={form.record}>
          {template.lines.map((line) => {
            const item = itemOf(kits, line.consumable_code);
            return (
              <ReadRow
                key={line.consumable_code}
                label={item?.name ?? line.consumable_code}
                value={item?.tool === false ? amountOf(line.quantity, item.sku) : String(line.quantity)}
              />
            );
          })}
        </div>
      </FormDrawer>
    );
  }
  const copying = what === "copy";
  return (
    <FormDrawer title={copying ? words.add : template.name} onClose={onClose}>
      <TemplateForm
        kits={kits}
        from={template}
        send={(next) => (copying ? kitsApi.addTemplate(next) : kitsApi.changeTemplate(template.id, next))}
        onSaved={(next) => {
          props.onSaved(next, copying ? words.added : words.saved);
        }}
        onCancel={onClose}
      />
      {!copying && (
        <div className={form.recordFoot}>
          <DeleteAction
            name={template.name}
            send={() => kitsApi.deleteTemplate(template.id)}
            refusal={(code) => errorText(words.errors, { code })}
            onDeleted={() => {
              props.onSaved(
                (now) => ({ ...now, templates: now.templates.filter((each) => each.id !== template.id) }),
                words.deleted,
              );
            }}
          />
        </div>
      )}
    </FormDrawer>
  );
}

/** Add a template, the page's action: it waits for an item to put in one. */
function AddAction({ kits, onAdded }: { kits: Kits; onAdded: (kits: Kits) => void }) {
  return (
    <PageActions>
      <DrawerButton
        icon={ACTION_ICONS.plus}
        primary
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

export function KitTemplatesScreen() {
  const [loaded, retry, setKits] = useLoad(kitsApi.templates);
  const kits = valueOfLoad(loaded);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [said, say] = useSaid();
  const access = useAccess();
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  if (kits === null) return <PanelLoading />;
  const mayAdd = access.mayCall("POST /api/kit-templates");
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
      <Panel titleId="kit-templates" title={words.title}>
        <TemplateTable
          kits={kits}
          mayCopy={mayAdd}
          mayIssue={access.mayCall("POST /api/technicians/{id}/kit/deliveries") && kits.joiners.length > 0}
          mayDelete={access.mayCall("DELETE /api/kit-templates/{id}")}
          onOpen={(next) => {
            say(null);
            setOpened(next);
          }}
          onDeleted={(ids) => {
            setKits((now) => ({ ...now, templates: now.templates.filter((each) => !ids.has(each.id)) }));
          }}
        />
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {opened !== null && (
          <OpenedDrawer
            kits={kits}
            opened={opened}
            mayChange={access.mayCall("PATCH /api/kit-templates/{id}")}
            onSaved={saved}
            onIssued={(what) => {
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
