// Why an item can't be deleted, a consumable, a hair patch or a tool: what names it (src/domain/inventory/consumables.ts).
// Only Items and Packages read it, loaded with them.

export const ITEM_KEPT = {
  has_pieces: "It has labelled tools, so it can be retired but not deleted.",
  has_stock: "It has been in stock, so it can be retired but not deleted.",
  used_on_visit: "It was used on a visit, so it can be retired but not deleted.",
  has_orders: "It’s on a purchase order, so it can be retired but not deleted.",
  supplier_lists: "A supplier lists it, so it can be retired but not deleted.",
  in_use: "A kit template, add-on, count or supply plan has it, so it can be retired but not deleted.",
};
