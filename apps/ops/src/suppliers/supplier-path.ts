import { SUPPLIER_TABS, type SupplierTab } from "../route.ts";

/** A supplier's page on the tab named; its items without one. Kept from ../route.ts, which every first load fetches. */
export const supplierPath = (supplierId: string, tab: SupplierTab = SUPPLIER_TABS[0]): string =>
  `/suppliers/${supplierId}/${tab}`;
