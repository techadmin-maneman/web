// Why an item can't be deleted, a consumable, a hair patch or a tool: what names it (src/domain/inventory/consumables.ts).
// Only Items and Packages read it, loaded with them.

export const ITEM_KEPT = {
  has_pieces: "It has labelled tools. Retire it instead.",
  has_stock: "It has been in stock. Retire it instead.",
  used_on_visit: "It was used on a visit. Retire it instead.",
  has_orders: "It’s on a purchase order. Retire it instead.",
  supplier_lists: "A supplier lists it. Retire it instead.",
  in_use: "Still in use. Retire it instead.",
};

/** The same of one already retired: retiring it is no way out. */
export const RETIRED_ITEM_KEPT: typeof ITEM_KEPT = {
  has_pieces: "It has labelled tools, so it can’t be deleted.",
  has_stock: "It has been in stock, so it can’t be deleted.",
  used_on_visit: "It was used on a visit, so it can’t be deleted.",
  has_orders: "It’s on a purchase order, so it can’t be deleted.",
  supplier_lists: "A supplier lists it, so it can’t be deleted.",
  in_use: "A kit template, add-on, count or supply plan uses it.",
};
