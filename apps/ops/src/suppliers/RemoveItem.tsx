// An item taken off a supplier's list at the foot of its drawer (./SupplierItems.tsx), with Undo.

import { VERBS } from "@maneman/brand/action-icons";
import form from "@maneman/ui/forms.module.css";
import { settings } from "../content/settings.ts";
import { TakeOff } from "../lib/take-off.tsx";
import { suppliersApi, type Supplier, type Suppliers } from "./suppliers-api.ts";

const copy = settings.suppliers;
const words = copy.item.removing;

export function RemoveItem(props: {
  readonly supplier: Supplier;
  readonly code: string;
  readonly name: string;
  readonly onSaved: (suppliers: Suppliers) => void;
  readonly onGone: () => void;
}) {
  const { supplier, code, name } = props;
  const isOn = (now: Suppliers) =>
    now.suppliers.some(({ id, items }) => id === supplier.id && items.some((each) => each.consumable_code === code));
  return (
    <div className={form.recordFoot}>
      <TakeOff
        {...{ icon: VERBS.delete, label: words.label(name), errors: copy.errors }}
        removal={{
          name,
          send: () => suppliersApi.removeSupplierItem(supplier.id, code),
          took: ({ undo_item }) => undo_item,
          putBack: (item) => suppliersApi.setSupplierItem(supplier.id, item),
          ...{ read: suppliersApi.suppliers, isOn },
          shows: (now) => {
            if (!isOn(now)) props.onGone();
            props.onSaved(now);
          },
        }}
      >
        {words.open}
      </TakeOff>
    </div>
  );
}
